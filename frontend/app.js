const $ = (id) => document.getElementById(id);
const CHUNK_LINES = 60; // matches chunk_size in backend/rag.py
const LINE_HEIGHT = 20; // matches .viewer-body in style.css
const NARROW = matchMedia("(max-width: 1000px)");

let repo = null;
let allPaths = [];
let indexed = new Set();
let scopeFile = null;
let openPath = null;
let polling = null;
let busy = false;

// ── Helpers ───────────────────────────────────────────────────────────────────
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function api(path, body) {
  const options = body && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error(
      "GitMind isn't running. Start it with the gitmind command, then try again.",
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Something went wrong on the server.",
    );
  }
  return data;
}

function githubUrl(path, line) {
  const encode = (p) => p.split("/").map(encodeURIComponent).join("/");
  // plain=1 so line links also work on rendered files such as Markdown
  const anchor = line ? `#L${line}` : "";
  return `${repo.url}/blob/${encode(repo.default_branch)}/${encode(path)}?plain=1${anchor}`;
}

// ── Loading a repo ────────────────────────────────────────────────────────────
function stopPolling() {
  clearInterval(polling);
  polling = null;
  $("btnLoad").disabled = false;
  $("progress").hidden = true;
}

function showLoadError(message) {
  stopPolling();
  $("urlError").textContent = message;
  $("urlError").hidden = false;
}

function showProgress(width, text) {
  $("btnLoad").disabled = true;
  $("urlError").hidden = true;
  $("progress").hidden = false;
  $("progressBar").style.width = width;
  $("progressText").textContent = text;
}

async function loadRepo() {
  const url = $("urlInput").value.trim();
  if (!url) return showLoadError("Enter a GitHub repo URL first.");
  showProgress("8%", "Starting");
  try {
    await api("/repo/load", { url });
    startPolling();
  } catch (e) {
    showLoadError(e.message);
  }
}

function startPolling() {
  clearInterval(polling);
  polling = setInterval(async () => {
    let status;
    try {
      status = await api("/repo/status");
    } catch {
      return; // brief hiccup, the next poll retries
    }
    if (!polling) return; // an older poll came back late
    if (status.status === "fetching") {
      showProgress("35%", "Downloading files from GitHub");
    } else if (status.status === "indexing") {
      showProgress("75%", status.progress);
    } else if (status.status === "error") {
      showLoadError(status.error || "Could not load this repo.");
    } else if (status.status === "ready") {
      stopPolling();
      openWorkspace(status);
    }
  }, 800);
}

function openWorkspace(status) {
  repo = status.repo;
  allPaths = status.file_tree;
  indexed = new Set(status.indexed_paths);
  $("repoName").textContent = repo.full_name;
  $("repoName").href = repo.url;
  $("repoMeta").textContent = [
    repo.language,
    `${repo.stars.toLocaleString()} stars`,
    `${repo.forks.toLocaleString()} forks`,
    `${status.files_indexed} files read`,
  ].join(", ");
  document.body.dataset.view = "work";
  $("work").classList.toggle("no-tree", NARROW.matches);
  renderTree();
  showIntro();
  $("msgInput").focus();
}

// ── File tree ─────────────────────────────────────────────────────────────────
function renderTree() {
  const query = $("treeSearch").value.trim().toLowerCase();
  const paths = allPaths.filter((p) => p.toLowerCase().includes(query));
  const root = { dirs: new Map(), files: [] };
  for (const path of paths) {
    const parts = path.split("/");
    const name = parts.pop();
    let dir = root;
    for (const part of parts) {
      if (!dir.dirs.has(part)) {
        dir.dirs.set(part, { dirs: new Map(), files: [] });
      }
      dir = dir.dirs.get(part);
    }
    dir.files.push({ name, path });
  }

  const open = Boolean(query) || paths.length <= 40;
  const nodes = buildTree(root, open);
  if (!nodes.length) {
    nodes.push(
      el("p", { className: "tree-none", textContent: "No matching files." }),
    );
  }
  $("treeList").replaceChildren(...nodes);
  markActiveFile();
}

function buildTree(dir, open) {
  const nodes = [];
  for (const [name, child] of dir.dirs) {
    nodes.push(
      el(
        "details",
        { open },
        el("summary", { textContent: name }),
        el("div", {}, ...buildTree(child, open)),
      ),
    );
  }
  for (const { name, path } of dir.files) {
    const readable = indexed.has(path);
    const button = el("button", {
      type: "button",
      className: "tree-file",
      textContent: name,
      disabled: !readable,
      title: readable ? path : `${path} (not read by GitMind)`,
      onclick: () => pickFile(path),
    });
    button.dataset.path = path;
    nodes.push(button);
  }
  return nodes;
}

function markActiveFile() {
  for (const b of document.querySelectorAll(".tree-file")) {
    const active = b.dataset.path === openPath;
    b.classList.toggle("active", active);
    if (!active) continue;
    // Reveal the open file inside its folders
    for (let d = b.closest("details"); d; d = d.parentElement.closest("details")) {
      d.open = true;
    }
  }
}

function pickFile(path) {
  setScope(path);
  if (NARROW.matches) $("work").classList.add("no-tree");
  else openFile(path);
  if (!$("msgInput").value.trim()) $("msgInput").value = "Explain this file";
  resizeInput();
  $("msgInput").focus();
}

function setScope(path) {
  scopeFile = path;
  $("scope").hidden = !path;
  $("scopeName").textContent = path || "";
  $("msgInput").placeholder = path
    ? "Ask about this file"
    : "Ask about this repo";
}

// ── File viewer ───────────────────────────────────────────────────────────────
function highlightInto(node, code, language) {
  if (language && hljs.getLanguage(language)) {
    node.innerHTML = hljs.highlight(code, { language }).value;
  } else {
    node.textContent = code;
  }
}

async function openFile(path, line) {
  let file;
  try {
    file = await api(`/repo/file?path=${encodeURIComponent(path)}`);
  } catch (e) {
    addAnswer(e.message, [], true);
    return;
  }
  openPath = path;
  const content = file.content.replace(/\r\n/g, "\n");
  const lines = content.split("\n").length;
  highlightInto($("viewerCode"), content, path.split(".").pop().toLowerCase());
  $("viewerGutter").textContent = Array.from(
    { length: lines },
    (_, i) => i + 1,
  ).join("\n");
  $("viewerPath").textContent = path;
  $("viewerPath").title = path;
  $("viewerLink").href = githubUrl(path, line);
  $("work").classList.add("with-file");

  const marker = $("viewerMarker");
  marker.hidden = !line;
  if (line) {
    const count = Math.min(CHUNK_LINES, lines - line + 1);
    marker.style.top = `${(line - 1) * LINE_HEIGHT}px`;
    marker.style.height = `${count * LINE_HEIGHT}px`;
  }
  const top = line ? Math.max(0, (line - 3) * LINE_HEIGHT) : 0;
  $("viewerBody").scrollTo(0, top);
  setActiveCite(null);
  markActiveFile();
}

function setActiveCite(cite) {
  for (const c of document.querySelectorAll(".cite.active")) {
    c.classList.remove("active");
  }
  cite?.classList.add("active");
}

function closeFile() {
  openPath = null;
  $("work").classList.remove("with-file");
  setActiveCite(null);
  markActiveFile();
}

// ── Messages ──────────────────────────────────────────────────────────────────
const STARTERS = [
  "What does this repo do?",
  "Where does the program start?",
  "How is the project structured?",
  "Which dependencies matter most?",
  "Are there any likely bugs?",
];

function showIntro() {
  const about = repo.description === "No description" ? "" : repo.description;
  const starters = STARTERS.map((q) =>
    el("button", {
      type: "button",
      textContent: q,
      onclick: () => {
        setScope(null);
        send(q);
      },
    }),
  );
  $("messages").replaceChildren(
    el(
      "div",
      { className: "intro" },
      el("h2", { textContent: `What do you want to know about ${repo.name}?` }),
      el("p", { textContent: about || "Pick a file to ask about just that file." }),
      el("div", { className: "starters" }, ...starters),
    ),
  );
}

function scrollDown() {
  $("messages").scrollTop = $("messages").scrollHeight;
}

function addQuestion(text, file) {
  const q = el("div", { className: "q" });
  if (file) q.append(el("small", { textContent: file }));
  q.append(text);
  $("messages").append(q);
  return q;
}

function renderMarkdown(markdown) {
  const body = el("div");
  // Answers can quote untrusted repo content, so sanitize before inserting
  body.innerHTML = DOMPurify.sanitize(
    marked.parse(markdown, { breaks: true, gfm: true }),
  );

  for (const code of body.querySelectorAll("pre > code")) {
    const language = /language-(\S+)/.exec(code.className)?.[1];
    highlightInto(code, code.textContent, language);
    const copy = el("button", {
      type: "button",
      className: "copy",
      textContent: "Copy",
      onclick: async () => {
        await navigator.clipboard.writeText(code.textContent);
        copy.textContent = "Copied";
        setTimeout(() => (copy.textContent = "Copy"), 1800);
      },
    });
    const pre = code.parentElement;
    const box = el("div", { className: "code" });
    pre.replaceWith(box);
    box.append(pre, copy);
  }

  // File paths mentioned in the answer open in the viewer
  for (const code of body.querySelectorAll(":not(pre) > code")) {
    const path = code.textContent;
    if (!indexed.has(path)) continue;
    code.classList.add("path");
    code.tabIndex = 0;
    code.setAttribute("role", "button");
    code.onclick = () => openFile(path);
    code.onkeydown = (e) => {
      if (e.key === "Enter") openFile(path);
    };
  }
  return body;
}

function addAnswer(text, sources, failed = false) {
  const answer = el("div", { className: failed ? "a failed" : "a" });
  answer.append(failed ? text : renderMarkdown(text));
  if (sources.length) {
    const cites = sources.map((s) => {
      const cite = el("button", {
        type: "button",
        className: "cite",
        textContent: `${s.path}:${s.line}`,
        title: "Show these lines",
        onclick: async () => {
          await openFile(s.path, s.line);
          setActiveCite(cite);
        },
      });
      return cite;
    });
    answer.append(el("div", { className: "sources" }, ...cites));
  }
  $("messages").append(answer);
}

async function send(text) {
  text = text.trim();
  if (!text || busy) return;
  busy = true;
  $("btnSend").disabled = true;
  $("btnClear").disabled = true;
  $("msgInput").value = "";
  resizeInput();

  const file = scopeFile;
  const question = addQuestion(text, file);
  const thinking = el(
    "div",
    { className: "a thinking" },
    el("span", { textContent: "Reading the code" }),
  );
  $("messages").append(thinking);
  scrollDown();
  try {
    const reply = await api("/chat", { question: text, file });
    thinking.remove();
    addAnswer(reply.answer, reply.sources);
  } catch (e) {
    thinking.remove();
    addAnswer(e.message, [], true);
  } finally {
    busy = false;
    $("btnSend").disabled = false;
    $("btnClear").disabled = false;
    question.scrollIntoView({ block: "start" });
    $("msgInput").focus({ preventScroll: true });
  }
}

function resizeInput() {
  const input = $("msgInput");
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
}

// ── Events ────────────────────────────────────────────────────────────────────
$("loadForm").onsubmit = (e) => {
  e.preventDefault();
  if (!$("btnLoad").disabled) loadRepo();
};
$("examples").onclick = (e) => {
  if (!e.target.dataset.url || $("btnLoad").disabled) return;
  $("urlInput").value = e.target.dataset.url;
  loadRepo();
};
$("composer").onsubmit = (e) => {
  e.preventDefault();
  send($("msgInput").value);
};
$("msgInput").oninput = resizeInput;
$("msgInput").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send($("msgInput").value);
  }
};
$("treeSearch").oninput = renderTree;
$("btnTree").onclick = () => $("work").classList.toggle("no-tree");
$("scopeClear").onclick = () => {
  setScope(null);
  $("msgInput").focus();
};
$("viewerClose").onclick = closeFile;
$("btnTheme").onclick = () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
};
$("btnClear").onclick = async () => {
  try {
    await api("/chat/clear", {});
    setScope(null);
    showIntro();
  } catch (e) {
    addAnswer(e.message, [], true);
  }
};
$("btnReset").onclick = async () => {
  try {
    await api("/repo/reset", {});
    location.reload();
  } catch (e) {
    addAnswer(e.message, [], true);
  }
};

// ── Start: pick up where the server is, so a page refresh keeps the repo ──────
api("/repo/status")
  .then((status) => {
    if (status.status === "ready") {
      openWorkspace(status);
    } else if (["fetching", "indexing"].includes(status.status)) {
      showProgress("35%", status.progress);
      startPolling();
    } else {
      $("urlInput").focus();
    }
  })
  .catch((e) => showLoadError(e.message));
