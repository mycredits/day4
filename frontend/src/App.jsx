import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const demoAccounts = [
  { name: "Phani Kumar", email: "phanikumar@gmail.com", password: "123456", initials: "PK", color: "sage" }
];
const guestAccount = { name: "Guest", email: "guest@meridian.local", initials: "G", color: "sage" };

const suggestions = [
  { category: "Build", text: "Help me debug a React state update" },
  { category: "Think", text: "Compare two approaches to product discovery" },
  { category: "Explore", text: "Explain how vector search works, simply" }
];

function App() {
  const [account, setAccount] = useState(() => {
    try {
      const savedAccount = JSON.parse(localStorage.getItem("meridian-account"));
      const knownEmails = [guestAccount.email, ...demoAccounts.map((profile) => profile.email)];
      if (knownEmails.includes(savedAccount?.email)) return savedAccount;
      localStorage.removeItem("meridian-account");
      return guestAccount;
    } catch {
      return guestAccount;
    }
  });
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const scrollRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    if (account) loadConversations();
  }, [account]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isSending]);

  async function loadConversations() {
    try {
      const response = await fetch(`/api/conversations?owner=${encodeURIComponent(account.email)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load conversations.");
      setConversations(data);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function openConversation(id) {
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/conversations/${id}?owner=${encodeURIComponent(account.email)}`
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not open conversation.");
      setActiveId(data.id);
      setMessages(data.messages);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }

  function startNewChat() {
    setActiveId(null);
    setMessages([]);
    setDraft("");
    setError("");
    textareaRef.current?.focus();
  }

  async function sendMessage(event) {
    event?.preventDefault();
    const prompt = draft.trim();
    if (!prompt || isSending || !account) return;
    setDraft("");
    setError("");
    setMessages((current) => [...current, { role: "user", content: prompt }]);
    setIsSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: account.email,
          conversationId: activeId,
          prompt
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The request failed.");
      setActiveId(data.conversationId);
      setMessages((current) => [
        ...current,
        { ...data.assistantMessage, routing: data.routing }
      ]);
      await loadConversations();
    } catch (requestError) {
      setError(requestError.message);
      setMessages((current) => current.slice(0, -1));
      setDraft(prompt);
    } finally {
      setIsSending(false);
      textareaRef.current?.focus();
    }
  }

  function signIn(event) {
    event.preventDefault();
    const found = demoAccounts.find(
      (item) => item.email === loginEmail.trim().toLowerCase() && item.password === loginPassword
    );
    if (!found) {
      setLoginError("That email and password don't match the demo account.");
      return;
    }
    useAccount(found);
  }

  function useAccount(profile) {
    const identity = { name: profile.name, email: profile.email, initials: profile.initials, color: profile.color };
    localStorage.setItem("meridian-account", JSON.stringify(identity));
    setAccount(identity);
    setShowLogin(false);
    setLoginError("");
  }

  function signOut() {
    localStorage.removeItem("meridian-account");
    setAccount(guestAccount);
    setMessages([]);
    setActiveId(null);
  }

  async function copyMessage(message, index) {
    await navigator.clipboard.writeText(message.content);
    setCopiedId(index);
    window.setTimeout(() => setCopiedId(null), 1500);
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  }

  const isEmpty = messages.length === 0;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); startNewChat(); }}>
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>meridian<span className="brand-period">.</span></span>
        </a>

        <button className="new-chat-button" onClick={startNewChat}>
          <span className="plus-icon">+</span> New conversation
          <span className="shortcut">⌘ K</span>
        </button>

        <div className="sidebar-label">YOUR WORKSPACE</div>
        <div className="history-list">
          {conversations.length === 0 ? (
            <p className="empty-history">Your conversations will appear here.</p>
          ) : conversations.map((conversation) => (
            <button
              className={`history-item ${activeId === conversation.id ? "selected" : ""}`}
              key={conversation.id}
              onClick={() => openConversation(conversation.id)}
              title={conversation.title}
            >
              <span className="history-dot" />
              <span>{conversation.title}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-bottom">
          <div className="routing-note">
            <span className="routing-note-icon">↗</span>
            <div>
              <strong>Thoughtful routing</strong>
              <p>Gemini picks the model that fits.</p>
            </div>
          </div>
          <button className="profile-button" onClick={() => account?.email === guestAccount.email ? setShowLogin(true) : signOut()}>
            <span className={`avatar ${account?.color || "sage"}`}>{account?.initials || "?"}</span>
            <span className="profile-copy">
              <strong>{account?.email === guestAccount.email ? "Guest workspace" : account?.name}</strong>
              <small>{account?.email === guestAccount.email ? "Continue without sign-in" : "Demo account · sign out"}</small>
            </span>
            <span className="profile-menu">{account ? "↗" : "＋"}</span>
          </button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="workspace-name"><span className="workspace-dot" /> Personal workspace <span className="chevron">⌄</span></div>
          <div className="topbar-right">
            <span className="routing-status"><span /> Automatic routing</span>
            <button className="topbar-login" onClick={() => account?.email === guestAccount.email ? setShowLogin(true) : signOut()}>
              {account?.email === guestAccount.email ? "Sign in" : "Sign out"}
            </button>
          </div>
        </header>

        <section className={`conversation-area ${isEmpty ? "welcome-state" : ""}`}>
          {isEmpty ? (
            <div className="welcome">
              <div className="welcome-eyebrow"><span className="eyebrow-line" /> ONE QUESTION. THE RIGHT MODEL. <span className="eyebrow-line" /></div>
              <h1>A clearer way<br />to <em>think things through.</em></h1>
              <p className="welcome-copy">Ask anything. Meridian routes your prompt to Gemini or ChatGPT<br className="desktop-break" /> with Gemini, then brings the answer back here.</p>
              <div className="suggestion-grid">
                {suggestions.map((suggestion) => (
                  <button className="suggestion-card" key={suggestion.category} onClick={() => { setDraft(suggestion.text); textareaRef.current?.focus(); }}>
                    <span>{suggestion.category}</span>
                    <strong>{suggestion.text}</strong>
                    <span className="suggestion-arrow">↗</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message, index) => (
                <article className={`message-row ${message.role}`} key={`${index}-${message.role}`}>
                  {message.role === "assistant" ? (
                    <div className="assistant-avatar"><span className="brand-mark small"><i /><i /><i /></span></div>
                  ) : (
                    <div className={`avatar message-avatar ${account?.color || "sage"}`}>{account?.initials || "G"}</div>
                  )}
                  <div className="message-body">
                    <div className="message-meta">
                      <strong>{message.role === "assistant" ? "Meridian" : account?.name || "You"}</strong>
                      {message.model && <span className={`model-tag ${message.model}`}>{message.model === "openai" ? "ChatGPT" : "Gemini"} <span>· selected by Gemini router</span></span>}
                    </div>
                    {message.role === "assistant" ? (
                      <>
                        <div className="markdown-content"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div>
                        {message.routing?.reason && <div className="route-reason"><span>↗</span> {message.routing.reason}</div>}
                        <button className="copy-button" onClick={() => copyMessage(message, index)}>{copiedId === index ? "Copied" : "Copy answer"}</button>
                      </>
                    ) : <p className="user-content">{message.content}</p>}
                  </div>
                </article>
              ))}
              {isSending && (
                <article className="message-row assistant">
                  <div className="assistant-avatar"><span className="brand-mark small"><i /><i /><i /></span></div>
                  <div className="message-body">
                    <div className="message-meta"><strong>Meridian</strong><span className="thinking-label">Routing your request</span></div>
                    <div className="thinking-dots"><i /><i /><i /></div>
                  </div>
                </article>
              )}
              <div ref={scrollRef} />
            </div>
          )}
          {isLoading && <div className="load-overlay">Opening conversation…</div>}
        </section>

        <footer className="composer-wrap">
          {error && <div className="error-banner" role="alert"><span>!</span>{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
          <form className="composer" onSubmit={sendMessage}>
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask something worth thinking about…"
              rows="1"
              maxLength="12000"
              aria-label="Your message"
            />
            <div className="composer-bottom">
              <span className="composer-hint"><kbd>↵</kbd> to send <span>·</span> <kbd>shift + ↵</kbd> for a new line</span>
              <button className="send-button" type="submit" disabled={!draft.trim() || isSending}>
                {isSending ? "Working…" : "Send"} <span>↑</span>
              </button>
            </div>
          </form>
          <p className="disclaimer">Responses come from third-party models. Review important information before relying on it.</p>
        </footer>
      </main>

      {showLogin && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowLogin(false); }}>
          <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title">
            <button className="modal-close" onClick={() => setShowLogin(false)} aria-label="Close sign-in">×</button>
            <span className="modal-kicker">A SMALL, SHARED SPACE</span>
            <h2 id="login-title">Welcome back.</h2>
            <p>Sign in with a demo profile, or keep going as a guest. No real authentication is enabled.</p>
            <form className="login-form" onSubmit={signIn}>
              <label>Email address<input type="email" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} placeholder="phanikumar@gmail.com" required /></label>
              <label>Password<input type="password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} placeholder="Your demo password" required /></label>
              {loginError && <p className="login-error" role="alert">{loginError}</p>}
              <button className="login-submit" type="submit">Continue <span>→</span></button>
            </form>
            <div className="demo-profiles">
              <span className="sidebar-label">DEMO PROFILES</span>
              {demoAccounts.map((profile) => (
                <button key={profile.email} className="demo-profile" onClick={() => useAccount(profile)}>
                  <span className={`avatar ${profile.color}`}>{profile.initials}</span>
                  <span><strong>{profile.name}</strong><small>{profile.email} · {profile.password}</small></span>
                  <span className="profile-arrow">↗</span>
                </button>
              ))}
            </div>
            <button className="guest-link" onClick={() => { setShowLogin(false); setLoginError(""); }}>Continue as a guest instead</button>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
