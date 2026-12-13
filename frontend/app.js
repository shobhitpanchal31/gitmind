const API = "http://127.0.0.1:8000";

// ── DOM refs ──────────────────────────────────────────────────────────────────
const urlInput = document.getElementById("urlInput");
const btnLoad = document.getElementById("btnLoad");
const goText = document.getElementById("goText");
const goSpinner = document.getElementById("goSpinner");
const urlError = document.getElementById("urlError");
const repoHeader = document.getElementById("repoHeader");
const hRepoName = document.getElementById("hRepoName");
const hStars = document.getElementById("hStars");
const hForks = document.getElementById("hForks");
const hLang = document.getElementById("hLang");
const hFiles = document.getElementById("hFiles");
const btnReset = document.getElementById("btnReset");
const progressSection = document.getElementById("progressSection");
const progressLabel = document.getElementById("progressLabel");
const progressBar = document.getElementById("progressBar");
const progressSub = document.getElementById("progressSub");
const treeSection = document.getElementById("treeSection");
const treeList = document.getElementById("treeList");
const treeBadge = document.getElementById("treeBadge");
const treeSearch = document.getElementById("treeSearch");
const sqSection = document.getElementById("sqSection");
const sqGrid = document.getElementById("sqGrid");
const landing = document.getElementById("landing");
const messages = document.getElementById("messages");
const inputDock = document.getElementById("inputDock");
const msgInput = document.getElementById("msgInput");
const btnSend = document.getElementById("btnSend");
const clearBtn = document.getElementById("clearBtn");

// ── State ─────────────────────────────────────────────────────────────────────
let polling = null;
let isSending = false;
let allFiles = [];

// ── Marked config ─────────────────────────────────────────────────────────────
marked.setOptions({ breaks: true, gfm: true });

// Override renderer for code blocks
const renderer = new marked.Renderer();
renderer.code = (code, lang) => {
  const language = lang || "plaintext";
  let highlighted;
  try {
    highlighted =
      lang && hljs.getLanguage(lang)
        ? hljs.highlight(code, { language }).value
        : hljs.highlightAuto(code).value;
  } catch {
    highlighted = code;
  }
  return `
    <div class="code-block-wrap">
      <div class="code-block-header">
        <span>${language}</span>
        <button class="copy-btn" onclick="copyCode(this)">Copy</button>
      </div>
      <pre><code class="hljs language-${language}">${highlighted}</code></pre>
    </div>`;
};
marked.use({ renderer });

// ── Helpers ───────────────────────────────────────────────────────────────────
function copyCode(btn) {
  const code = btn.closest(".code-block-wrap").querySelector("code").innerText;
  navigator.clipboard.writeText(code).then(() => {
    btn.textContent = "Copied!";
    btn.classList.add("copied");
    setTimeout(() => {
      btn.textContent = "Copy";
      btn.classList.remove("copied");
    }, 2000);
  });
}
window.copyCode = copyCode;

function timeNow() {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function showError(msg) {
  urlError.textContent = msg;
  urlError.style.display = "block";
}
function hideError() {
  urlError.style.display = "none";
}

function setLoadingBtn(on) {
  btnLoad.disabled = on;
  goText.style.display = on ? "none" : "inline";
  goSpinner.style.display = on ? "inline-block" : "none";
}

function scrollBottom() {
  messages.scrollTop = messages.scrollHeight;
}

// ── File icon ─────────────────────────────────────────────────────────────────
function icon(path) {
  const e = path.split(".").pop().toLowerCase();
  return (
    {
      py: "🐍",
      js: "🟨",
      ts: "🔷",
      jsx: "⚛️",
      tsx: "⚛️",
      java: "☕",
      go: "🐹",
      rs: "🦀",
      cpp: "⚙️",
      c: "⚙️",
      h: "📋",
      cs: "💜",
      rb: "💎",
      php: "🐘",
      swift: "🍎",
      kt: "🟣",
      sql: "🗄️",
      md: "📝",
      json: "📋",
      yaml: "⚙️",
      yml: "⚙️",
      html: "🌐",
      css: "🎨",
      sh: "💻",
      vue: "💚",
      svelte: "🧡",
    }[e] || "📄"
  );
}

// ── Build file tree ───────────────────────────────────────────────────────────
function buildTree(paths) {
  allFiles = paths;
  renderTree(paths);
}

function renderTree(paths) {
  treeList.innerHTML = "";
  const folders = {};
  paths.forEach((p) => {
    const parts = p.split("/");
    const folder = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
    if (!folders[folder]) folders[folder] = [];
    folders[folder].push({ full: p, name: parts[parts.length - 1] });
  });
  Object.entries(folders).forEach(([folder, files]) => {
    if (folder) {
      const fd = document.createElement("div");
      fd.className = "tree-folder";
      fd.textContent = "📁 " + folder;
      treeList.appendChild(fd);
    }
    files.forEach((f) => {
      const el = document.createElement("div");
      el.className = "tree-file";
      el.style.paddingLeft = folder ? "20px" : "8px";
      el.innerHTML = `<span class="tree-file-icon">${icon(f.name)}</span><span>${escHtml(f.name)}</span>`;
      el.title = f.full;
      el.onclick = () => {
        msgInput.value = `Explain the file ${f.full}`;
        msgInput.focus();
        autoResize();
      };
      treeList.appendChild(el);
    });
  });
}

treeSearch.addEventListener("input", () => {
  const q = treeSearch.value.toLowerCase();
  renderTree(
    q ? allFiles.filter((p) => p.toLowerCase().includes(q)) : allFiles,
  );
});

// ── Load repo ─────────────────────────────────────────────────────────────────
async function loadRepo() {
  const url = urlInput.value.trim();
  if (!url) {
    showError("Enter a GitHub URL first");
    return;
  }
  hideError();
  setLoadingBtn(true);

  // Start loading
  try {
    const res = await fetch(`${API}/repo/load`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) {
      const d = await res.json();
      showError(d.detail || "Failed to start loading");
      setLoadingBtn(false);
      return;
    }
  } catch {
    showError("Cannot connect to server. Is it running on :8000?");
    setLoadingBtn(false);
    return;
  }

  // Show progress
  progressSection.style.display = "block";
  progressLabel.textContent = "Fetching repository...";
  progressBar.style.width = "15%";

  // Poll status
  let attempts = 0;
  polling = setInterval(async () => {
    attempts++;
    if (attempts > 300) {
      clearInterval(polling);
      showError("Timed out.");
      setLoadingBtn(false);
      return;
    }
    try {
      const res = await fetch(`${API}/repo/status`);
      const d = await res.json();

      if (d.status === "fetching") {
        progressLabel.textContent = "Fetching files from GitHub...";
        progressBar.style.width = "35%";
        progressSub.textContent = d.progress;
      } else if (d.status === "indexing") {
        progressLabel.textContent = "Building knowledge base...";
        progressBar.style.width = "70%";
        progressSub.textContent = d.progress;
      } else if (d.status === "ready") {
        clearInterval(polling);
        progressBar.style.width = "100%";
        setTimeout(() => {
          progressSection.style.display = "none";
          onReady(d);
          setLoadingBtn(false);
        }, 400);
      } else if (d.status === "error") {
        clearInterval(polling);
        progressSection.style.display = "none";
        showError(d.error || "Failed to load repository");
        setLoadingBtn(false);
      }
    } catch {
      /* ignore transient errors */
    }
  }, 800);
}

// ── On ready ──────────────────────────────────────────────────────────────────
function onReady(d) {
  const repo = d.repo;

  // Update header
  hRepoName.textContent = repo.full_name;
  hLang.textContent = repo.language || "";
  hStars.textContent = (repo.stars || 0).toLocaleString();
  hForks.textContent = (repo.forks || 0).toLocaleString();
  hFiles.textContent = d.files_indexed;
  repoHeader.style.display = "flex";
  btnReset.style.display = "flex";

  // File tree
  buildTree(d.file_tree || []);
  treeBadge.textContent = d.files_indexed;
  treeSection.style.display = "flex";

  // Starter questions
  buildStarterQuestions(repo.name);

  // Show chat UI
  landing.style.display = "none";
  messages.style.display = "flex";
  inputDock.style.display = "block";

  addBotMsg(
    `**${repo.full_name}** is ready to explore.\n\n${repo.description ? `*${repo.description}*\n\n` : ""}` +
      `Indexed **${d.files_indexed} files** — ${d.chunks} chunks in the knowledge base.\n\nWhat do you want to know?`,
    [],
  );

  msgInput.focus();
}

// ── Starter questions ─────────────────────────────────────────────────────────
const STARTERS = [
  "What does this repository do?",
  "Explain the main entry point",
  "How is the project structured?",
  "What are the key dependencies?",
  "How does authentication work?",
  "Find any potential bugs",
];

function buildStarterQuestions() {
  sqGrid.innerHTML = "";
  STARTERS.forEach((q) => {
    const el = document.createElement("div");
    el.className = "sq-item";
    el.textContent = q;
    el.onclick = () => sendMsg(q);
    sqGrid.appendChild(el);
  });
  sqSection.style.display = "block";
}

// ── Messages ──────────────────────────────────────────────────────────────────
function addUserMsg(text) {
  const div = document.createElement("div");
  div.className = "msg msg-user";
  div.innerHTML = `
    <div class="msg-header">
      <div class="avatar avatar-user">Y</div>
      <span class="msg-name">You</span>
      <span class="msg-time">${timeNow()}</span>
    </div>
    <div class="msg-body"><p>${escHtml(text)}</p></div>`;
  messages.appendChild(div);
  scrollBottom();
}

function addBotMsg(markdown, sources) {
  const div = document.createElement("div");
  div.className = "msg msg-bot";
  const sourcesHtml =
    sources && sources.length
      ? `<div class="sources">${sources.map((s) => `<span class="source-tag">${escHtml(s.path)}:${s.line}</span>`).join("")}</div>`
      : "";
  div.innerHTML = `
    <div class="msg-header">
      <div class="avatar avatar-bot">G</div>
      <span class="msg-name">GitMind</span>
      <span class="msg-time">${timeNow()}</span>
    </div>
    <div class="msg-body">${marked.parse(markdown)}</div>
    ${sourcesHtml}`;
  messages.appendChild(div);
  scrollBottom();
}

function addTyping() {
  const id = "typing_" + Date.now();
  const div = document.createElement("div");
  div.id = id;
  div.className = "typing-msg";
  div.innerHTML = `
    <div class="msg-header" style="padding: 0 28px 0; margin-bottom: 10px;">
      <div class="avatar avatar-bot">G</div>
      <span class="msg-name">GitMind</span>
    </div>
    <div class="typing-dots">
      <div class="dot"></div><div class="dot"></div><div class="dot"></div>
    </div>`;
  messages.appendChild(div);
  scrollBottom();
  return id;
}

function removeTyping(id) {
  document.getElementById(id)?.remove();
}

// ── Send message ──────────────────────────────────────────────────────────────
async function sendMsg(text) {
  text = text || msgInput.value.trim();
  if (!text || isSending) return;
  isSending = true;
  btnSend.disabled = true;
  msgInput.value = "";
  autoResize();

  addUserMsg(text);
  const tid = addTyping();

  try {
    const res = await fetch(`${API}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: text }),
    });
    removeTyping(tid);
    const d = await res.json();
    if (!res.ok) {
      addBotMsg(`❌ ${d.detail || "Error"}`, []);
    } else {
      addBotMsg(d.answer, d.sources || []);
    }
  } catch {
    removeTyping(tid);
    addBotMsg("❌ Connection error. Is the server running?", []);
  } finally {
    isSending = false;
    btnSend.disabled = false;
    msgInput.focus();
  }
}

// ── Auto-resize textarea ──────────────────────────────────────────────────────
function autoResize() {
  msgInput.style.height = "auto";
  msgInput.style.height = Math.min(msgInput.scrollHeight, 160) + "px";
}

// ── Event listeners ───────────────────────────────────────────────────────────
btnLoad.onclick = loadRepo;
urlInput.onkeydown = (e) => {
  if (e.key === "Enter") loadRepo();
};

btnSend.onclick = () => sendMsg();
msgInput.addEventListener("input", autoResize);
msgInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMsg();
  }
});

clearBtn.onclick = async () => {
  await fetch(`${API}/chat/clear`, { method: "POST" });
  messages.innerHTML = "";
  addBotMsg("Chat cleared. Ask me anything.", []);
};

btnReset.onclick = async () => {
  clearInterval(polling);
  await fetch(`${API}/repo/reset`, { method: "POST" }).catch(() => {});
  location.reload();
};

// Hint links
document.querySelectorAll(".hint-link").forEach((el) => {
  el.onclick = () => {
    urlInput.value = el.dataset.url;
  };
});

// Keyboard shortcut — Ctrl/Cmd+L focuses URL input
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "l") {
    e.preventDefault();
    urlInput.focus();
    urlInput.select();
  }
});

// ── Init ──────────────────────────────────────────────────────────────────────
urlInput.value = "https://github.com/tiangolo/fastapi";
