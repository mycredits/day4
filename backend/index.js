const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const cors = require("cors");
const express = require("express");
const mongoose = require("mongoose");
const OpenAI = require("openai");
const {
  FunctionCallingMode,
  GoogleGenerativeAI,
  SchemaType
} = require("@google/generative-ai");
const Conversation = require("./models/Conversation");

const app = express();
const port = process.env.PORT || 5000;
const ownerPattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));

const routeTool = {
  functionDeclarations: [
    {
      name: "select_chat_model",
      description:
        "Select exactly one chat model that best fits the user's latest request.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          model: {
            type: SchemaType.STRING,
            enum: ["gemini", "openai"],
            description:
              "Choose gemini for research, long-context synthesis, or multimodal-oriented tasks. Choose openai for coding, structured reasoning, and precise instruction following."
          },
          reason: {
            type: SchemaType.STRING,
            description: "A concise user-facing explanation for the selection."
          }
        },
        required: ["model", "reason"]
      }
    }
  ]
};

const routerInstructions = [
  "You are Meridian's model router. You do not answer the user.",
  "Call select_chat_model exactly once for every request.",
  "Choose only between gemini and openai based on the task's needs.",
  "Use gemini for research, long-context synthesis, and broad explanations.",
  "Use openai for code, exact instruction following, and structured reasoning.",
  "Keep the reason short, useful, and neutral. Never claim a model is universally best."
].join(" ");

function requireOwner(value) {
  if (typeof value !== "string" || value.length > 80 || !ownerPattern.test(value)) {
    const error = new Error("A valid workspace identity is required.");
    error.status = 400;
    throw error;
  }
  return value;
}

function requireConfigured(name) {
  if (!process.env[name]) {
    const error = new Error(`${name} is missing. Add it to the server .env file.`);
    error.status = 503;
    throw error;
  }
}

async function routeRequest(prompt) {
  requireConfigured("GEMINI_API_KEY");
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = client.getGenerativeModel({
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    systemInstruction: routerInstructions,
    tools: [routeTool],
    toolConfig: {
      functionCallingConfig: {
        mode: FunctionCallingMode.ANY,
        allowedFunctionNames: ["select_chat_model"]
      }
    }
  });

  const result = await model.generateContent({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0 }
  });
  const toolCall = result.response
    .functionCalls()
    ?.find((call) => call.name === "select_chat_model");
  if (!toolCall) {
    throw new Error("Gemini router did not return the required model-selection tool call.");
  }

  const selection = toolCall.args;
  if (!["gemini", "openai"].includes(selection.model)) {
    throw new Error("Gemini selected an unsupported chat model.");
  }
  return {
    model: selection.model,
    reason:
      typeof selection.reason === "string" && selection.reason.trim()
        ? selection.reason.trim()
        : "Selected for this request."
  };
}

async function generateOpenAI(messages) {
  requireConfigured("OPENAI_API_KEY");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const response = await client.chat.completions.create({
    model: process.env.OPENAI_MODEL || "gpt-6-luna",
    messages: messages.map(({ role, content }) => ({ role, content }))
  });
  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned an empty response.");
  return content;
}

async function generateGemini(messages) {
  requireConfigured("GEMINI_API_KEY");
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = client.getGenerativeModel({
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash"
  });
  const previousMessages = messages.slice(0, -1);
  const chat = model.startChat({
    history: previousMessages.map(({ role, content }) => ({
      role: role === "assistant" ? "model" : "user",
      parts: [{ text: content }]
    }))
  });
  const response = await chat.sendMessage(messages[messages.length - 1].content);
  const text = response.response.text();
  if (!text) throw new Error("Gemini returned an empty response.");
  return text;
}

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok", database: mongoose.connection.readyState === 1 });
});

app.get("/api/conversations", async (request, response, next) => {
  try {
    const owner = requireOwner(request.query.owner);
    const conversations = await Conversation.find({ owner })
      .select("title updatedAt messages")
      .sort({ updatedAt: -1 })
      .lean();
    response.json(
      conversations.map(({ _id, title, updatedAt, messages }) => ({
        id: _id,
        title,
        updatedAt,
        messageCount: messages.length
      }))
    );
  } catch (error) {
    next(error);
  }
});

app.get("/api/conversations/:id", async (request, response, next) => {
  try {
    const owner = requireOwner(request.query.owner);
    if (!mongoose.isValidObjectId(request.params.id)) {
      return response.status(400).json({ error: "Invalid conversation ID." });
    }
    const conversation = await Conversation.findOne({
      _id: request.params.id,
      owner
    }).lean();
    if (!conversation) return response.status(404).json({ error: "Conversation not found." });
    response.json({
      id: conversation._id,
      title: conversation.title,
      messages: conversation.messages
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/chat", async (request, response, next) => {
  try {
    const owner = requireOwner(request.body.owner);
    const prompt = typeof request.body.prompt === "string" ? request.body.prompt.trim() : "";
    if (!prompt || prompt.length > 12000) {
      return response.status(400).json({
        error: "Enter a message between 1 and 12,000 characters."
      });
    }

    const { model: selectedModel, reason } = await routeRequest(prompt);
    const conversationId = request.body.conversationId;
    let conversation;
    if (conversationId) {
      if (!mongoose.isValidObjectId(conversationId)) {
        return response.status(400).json({ error: "Invalid conversation ID." });
      }
      conversation = await Conversation.findOne({ _id: conversationId, owner });
      if (!conversation) return response.status(404).json({ error: "Conversation not found." });
    } else {
      conversation = new Conversation({
        owner,
        title: prompt.replace(/\s+/g, " ").slice(0, 72)
      });
    }

    const history = conversation.messages.map(({ role, content }) => ({ role, content }));
    const messages = [...history, { role: "user", content: prompt }];
    const content =
      selectedModel === "gemini"
        ? await generateGemini(messages)
        : await generateOpenAI(messages);

    conversation.messages.push(
      { role: "user", content: prompt },
      { role: "assistant", content, model: selectedModel }
    );
    await conversation.save();

    response.json({
      conversationId: conversation._id,
      title: conversation.title,
      userMessage: { role: "user", content: prompt },
      assistantMessage: { role: "assistant", content, model: selectedModel },
      routing: { model: selectedModel, reason }
    });
  } catch (error) {
    next(error);
  }
});

const clientBuildPath = path.join(__dirname, "..", "frontend", "dist");
app.use(express.static(clientBuildPath));
app.get("*", (request, response, next) => {
  if (request.path.startsWith("/api/")) return next();
  response.sendFile(path.join(clientBuildPath, "index.html"), (error) => {
    if (error) next();
  });
});

app.use((error, _request, response, _next) => {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  response.status(status).json({
    error: status === 500 ? "The request could not be completed. Check the server logs." : error.message
  });
});

async function start() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required. Copy .env.example to .env and configure it.");
  }
  await mongoose.connect(process.env.MONGODB_URI);
  app.listen(port, () => console.log(`Meridian API listening on port ${port}`));
}

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
