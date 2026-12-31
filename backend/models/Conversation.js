const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    model: { type: String, default: null },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    owner: { type: String, required: true, index: true },
    title: { type: String, required: true, maxlength: 90 },
    messages: { type: [messageSchema], default: [] }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Conversation", conversationSchema);
