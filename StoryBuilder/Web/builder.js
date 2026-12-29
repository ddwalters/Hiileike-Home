const hosted = location.pathname.replace(/\/$/, "") === "/story-builder";
let localEdits = false;
const $ = (s) => document.querySelector(s),
  copy = (x) => JSON.parse(JSON.stringify(x)),
  uid = () => crypto.randomUUID(),
  esc = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    ),
  storeKey = "da-story-builder-2";
const icons = {
  author: "M4 4h6v6H4z M14 14h6v6h-6z M7 10v7h7 M14 7h6 M17 4v6",
  atlas: "M3 12h5l5-6h8M8 12l5 6h8M3 10v4M20 4v4M20 16v4",
  campaign: "M4 22V3 M4 4c6-5 10 5 16 0v10c-6 5-10-5-16 0",
  scene: "M3 20h18V4H3z M3 16l6-6 4 4 3-3 5 5 M16 7h.01",
  cast: "M16 20v-2a6 6 0 00-12 0v2 M10 12a4 4 0 100-8 4 4 0 000 8 M17 5q5 4 0 7 M18 14q4 1 4 6",
  impact:
    "M5 10a2 2 0 100 4 2 2 0 000-4 M19 3a2 2 0 100 4 2 2 0 000-4 M19 17a2 2 0 100 4 2 2 0 000-4 M7 12h5 M17 5h-5v14h5",
  enc: "M12 3L3 8l9 5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  history: "M3 11a9 9 0 119 10 9 9 0 01-8-5 M3 4v7h7 M12 7v6l3 2",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  shield: "M12 2L3 6v6q0 6 9 10 9-4 9-10V6z M12 6v11 M8 10h8",
  sun: "M12 7a5 5 0 100 10 5 5 0 000-10 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1",
  star: "M12 1l2 8 8 3-8 2-2 9-2-9-8-2 8-3z",
  play: "M6 3l14 9-14 9z",
  right: "M4 12h16 M14 6l6 6-6 6",
  up: "M12 17V3 M5 10l7-7 7 7 M4 15v6h16v-6",
  save: "M12 3v12 M6 9l6 6 6-6 M4 15v6h16v-6",
  plus: "M12 4v16 M4 12h16",
  close: "M5 5l14 14M5 19L19 5",
  guide: "M12 2a10 10 0 100 20 10 10 0 000-20 M9 9a3 3 0 116 0q0 2-3 4v1 M12 17h.01",
  ok: "M4 12l5 5L20 6",
  pin: "M12 22s8-8 8-13a8 8 0 10-16 0c0 5 8 13 8 13 M12 6a3 3 0 100 6 3 3 0 000-6",
  box: "M12 2L2 8v9l10 5 10-5V8z M2 8l10 5 10-5 M12 13v9 M7 5l10 5",
  edit: "M16 4l4 4 M4 20l5-1L21 7l-4-4L5 15z",
  warn: "M12 3L2 21h20z M12 9v5 M12 17h.01",
  branch: "M6 3v13 M6 16a2.5 2.5 0 100 5 2.5 2.5 0 000-5 M18 3a2.5 2.5 0 100 5 2.5 2.5 0 000-5 M18 8q0 7-12 7",
};
const ico = (k) =>
    `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`,
  btn = (action, label, icon = "", cls = "border") =>
    `<button class="${cls}" data-do="${esc(action)}">${icon ? ico(icon) : ""}${esc(label)}</button>`,
  opts = (list, v) =>
    list
      .map(
        ([key, val]) =>
          `<option value="${esc(key)}" ${String(key) === String(v) ? "selected" : ""}>${esc(val)}</option>`,
      )
      .join(""),
  select = (key, items, val) => `<select aria-label="${esc(key)}" data-key="${key}">${opts(items, val)}</select>`,
  field = (k, l, v) =>
    `<label for="${k}">${l}</label><input id="${k}" value="${esc(v)}" maxlength="120" required>`,
  pill = (msg, w = false) => `<span class="badge ${w ? "warn" : ""}">${ico(w ? "warn" : "ok")}${esc(msg)}</span>`;
function saveFile(name, obj) {
  const url = URL.createObjectURL(
      new Blob([typeof obj === "string" ? obj : JSON.stringify(obj, null, 2)], {
        type: typeof obj === "string" ? "text/markdown" : "application/json",
      }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
function modal(t, body) {
  const el = $("#modal");
  el.innerHTML = `<header class="between"><h2>${esc(t)}</h2><button data-do="close" class="icon" aria-label="Close">${ico("close")}</button></header>${body}`;
  if (!el.open) el.showModal();
  el.scrollTop = 0;
}
function settingsMenu() {
  return `<button type="button" class="settings-toggle" popovertarget="site-settings" aria-label="Settings" title="Settings">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9.5 3h5l.5 2.5 2 .9 2.2-1.3 2.3 4-1.8 1.8v2.2l1.8 1.8-2.3 4-2.2-1.3-2 .9-.5 2.5h-5L9 18.5l-2-.9-2.2 1.3-2.3-4 1.8-1.8v-2.2L2.5 9.1l2.3-4L7 6.4l2-.9z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    </button>
    <section id="site-settings" class="settings-panel" popover="auto" aria-label="Settings">
        <hiileike-theme-picker></hiileike-theme-picker>
    </section>`;
}
async function saveToHome() {
  if (previousProject) {
    if (!confirm("Download a backup of your previous workspace and replace it with this one?")) return;
    saveFile("Previous-workspace.json", previousProject);
  }
  if (!homeToken) return toast("Reload to reconnect to Home. Download a backup before reloading.");
  if (saving) return;
  saving = true;
  syncLabel();
  try {
    const data = JSON.stringify(db);
    if (new Blob([data]).size > 12000000)
      throw Error("This draft exceeds 12 MB. Download a backup to keep your work.");
    const r = await fetch("/story-builder/draft", {
      method: "PUT",
      body: data,
      headers: {
        "Content-Type": "application/json",
        "X-Story-Version": version,
        RequestVerificationToken: homeToken,
      },
    });
    if (r.status === 409)
      throw Error("A newer draft is on Home. Download this copy first and reload to compare before saving.");
    if (!r.ok || r.redirected)
      throw Error("Home did not save your draft. Download a backup and check your session.");
    version = (await r.json()).version;
    previousProject = null;
    localEdits = JSON.stringify(db) !== data;
    toast("Saved to Hiileike Home");
  } catch (err) {
    modal("Draft still open", `<p>${esc(err.message)}</p>${btn("backup", "Download this copy", "save")}`);
  } finally {
    saving = false;
    syncLabel();
  }
}
const emptyWorkspace = () => ({format:"story-builder/2", draft:{studio:null}, revs:[], parent:""});
let db = emptyWorkspace();
let d = db.draft;
let page = "author", homeToken, version, saving = false, previousProject, timer, volatile = false;

function toast(message) {
  clearTimeout(timer);
  $("#toast").textContent = message;
  timer = setTimeout(() => $("#toast").textContent = "", 4000);
}

function closeModal() {
  $("#modal").close();
  $("#modal").replaceChildren();
}

function syncLabel() {
  const button = $("#saveHome");
  if (!button) return;
  button.disabled = saving || !homeToken || !d.studio;
  button.textContent = saving ? "Saving…" : !homeToken ? "Home unavailable" :
    localEdits ? "Save to Home" : "Saved to Home";
}

function persist() {
  localEdits = true;
  if (!hosted) {
    try {
      localStorage.setItem(storeKey, JSON.stringify(db));
      volatile = localEdits = false;
    } catch {
      volatile = true;
      toast("Browser storage is full or disabled. Download a backup before leaving.");
    }
  }
  syncLabel();
}

function snapshot(title) {
  const id = uid();
  db.revs.unshift({id, title, date:new Date().toISOString(), data:copy(d), parent:db.parent});
  db.parent = id;
  persist();
}

function checkpoint(label) {
  const last = db.revs.find(r=>r.id === db.parent);
  if (!last || JSON.stringify(last.data) !== JSON.stringify(d)) snapshot(label + " · " + d.studio.graph.title);
}

function validateWorkspace(project) {
  if (project?.format !== "story-builder/2" || !Array.isArray(project.revs) ||
      !project.revs.some(r=>r.id === project.parent)) throw Error("Choose a Story Builder workspace backup.");
  for (const rev of project.revs) {
    if (typeof rev.id !== "string" || typeof rev.title !== "string") throw Error("Invalid revision.");
  }
  for (const record of [project.draft,...project.revs.map(r=>r.data)]) {
    const {graph,baseline} = record.studio;
    validateStoryGraph(graph);
    if (baseline) {
      validateStoryGraph(baseline);
      if (baseline.id !== graph.id) throw Error("Invalid story source.");
    }
  }
  return project;
}

async function connect() {
  let workspace;
  try {
    if (hosted) {
      const r = await fetch("/story-builder/draft");
      if (!r.ok || r.redirected) throw Error();
      const data = await r.json();
      homeToken = data.token;
      version = data.version || "new";
      workspace = data.project;
    } else {
      workspace = JSON.parse(localStorage.getItem(storeKey));
      if (!workspace) previousProject = JSON.parse(localStorage.getItem("da-last-bell-builder-1"));
    }
  } catch {
    volatile = true;
    toast(hosted ? "Home is unavailable. Download a backup to keep your changes." : "Check browser storage. Keep a backup of your work.");
  }
  if (workspace) {
    try {
      db = validateWorkspace(workspace);
      d = db.draft;
    } catch {
      previousProject = workspace;
    }
  }
  if (unityStory.graph) {
    try { validateStoryGraph(unityStory.graph); }
    catch { unityStory.graph = null; toast("Check the active story in Unity. Its graph could not be opened."); }
  }
  const source = unityStory.graph;
  const current = d.studio;
  if (source && (!current || (current.baseline?.id === source.id &&
      studioSnapshot(current.graph) === studioSnapshot(current.baseline) &&
      studioSnapshot(current.graph) !== studioSnapshot(source)))) {
    return studioReplace(source,source);
  }
  render();
}

function welcome() {
  return `<section class="welcome">
    <div class="upper">Story Atlas</div><h1>Start your story</h1>
    <p>Open a plan from Unity or begin with a title. You can revise every part as you go.</p>
    <div class="starting-grid">
      <section class="box start-form"><h2>New story</h2>${newStoryForm()}
      <p class="soft">Creates a campaign, an opening chapter and a first event. Your premise goes on that event.</p></section>
      <section class="start-side"><h2>Already working in Unity?</h2>
      <p>Choose <b>Tools → Game → Story Atlas</b> and save your plan. Open the JSON from <b>Assets/_Game/Stories</b> here.</p>
      ${btn("studio:open","Open story","book")}<hr>
      <h3>How changes reach your game</h3>
      <p>Write and branch in the Atlas. Export a proposal and review it in Unity before saving. Use Story Workshop in Unity to bind dialogue to a scene NPC.</p>
      ${btn("guide","See the workflow","guide","link")}
      </section>
    </div>
    ${previousProject ? '<p class="note">An earlier workspace is available under Project files. Its data stays separate.</p>' : ""}
  </section>`;
}

function render() {
  studioUi.cancelMount?.();
  const linked = hosted ? '<hr><div class="upper">Links</div><a href="/lore">LoreBuilder ↗</a><a href="/project-notes">Project Notes ↗</a><a href="/planner">Planner ↗</a><a href="/planner/projects">Projects ↗</a><a href="/">Hiileike Home ↗</a>' : "";
  const active = d.studio;
  const items = [["author","Story Atlas"],["history","Revisions"],["cast","NPC greetings"]];
  $("#app").innerHTML = `<div class="header"><div class="brand"><svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M18 2 33 18 18 34 3 18Z M18 8v20M8 18h20M12 12l12 12M12 24l12-12"/><path fill="currentColor" d="M18 6l3 9 8 3-8 3-3 9-3-9-8-3 8-3Z"/></svg>Story Builder</div><div class="project">Demon’s Arcade</div><div class="grow"></div>
    ${hosted && active ? '<button id="saveHome" class="border" data-do="saveHome">Save to Home</button>' : ""}
    ${active ? btn("snapshot","Save revision","history","border") : ""}
    ${btn("guide","Help","guide","")}${settingsMenu()}</div>
    <div class="shell"><nav><div class="upper">Workspace</div>
    ${items.filter(([key])=>active || key!=="history").map(([key,label])=>btn("page:"+key,label,key,page===key?"active":"")).join("")}
    <hr>${btn("files","Project files","save","")}${btn("studio:source","Unity source","box","")}
    ${hosted && active ? btn("notes","Add from notes","book","") : ""}${linked}
    <div class="foot"><b>${esc(active?.graph.title || "Story Builder")}</b><p>${hosted ? "Account workspace" : volatile ? "Download a backup" : active ? "Saved in this browser" : "Offline workspace"}</p></div></nav>
    <main>${page==="cast" ? greetings() : !active ? welcome() : page==="history" ? revisions() : author()}</main></div>`;
  if (active && page==="author") mountAuthor();
  syncLabel();
}

function guide() {
  modal("From an idea to your scene", `<h3>1 · Build the story</h3>
    <p>Start in Unity under <b>Tools → Game → Story Atlas</b> or create a story here. Name the first event, write what happens, and save your node edits before moving on.</p>
    <h3>2 · Explore consequences</h3><p>Use <b>Add event</b> to continue, or <b>Turn into choice</b> to branch. Link both paths to a later event to bring them together. Trace shows connections. Read through follows the paths you write.</p>
    <h3>3 · Keep a version</h3><p>Save a revision before trying a different idea. ${hosted ? "Choose Save to Home to store your draft and revisions on your account." : "Your browser stores edits locally. Download a backup to keep a portable copy."}</p>
    <h3>4 · Apply it in Unity</h3><p>Export a proposal and choose <b>Review Proposal</b> in Story Atlas. Save the approved plan. Create the actual quests and dialogue in Node Tree. In <b>Tools → Game → Story Workshop</b>, bind greetings to NPCs and save the scene.</p>
    ${btn("close","Got it","ok","fill")}`);
}

function revisions() {
  return `<section class="journals"><div class="upper">Workspace history</div><h1>Revisions</h1>
    <p>Compare any version with the current story. Restoring a version keeps a copy of your current work.</p>
    ${db.revs.map(r=>`<div class="box log-row"><div class="grow"><h3>${esc(r.title)}</h3><small>${esc(r.data.studio.graph.title)} · ${esc(new Date(r.date).toLocaleString())}</small></div>
    ${r.data.studio.graph.id === d.studio.graph.id ? btn("compare:"+r.id,"Compare","impact") : ""}
    ${btn("restore:"+r.id,"Restore","history")}</div>`).join("")}</section>`;
}

function compareRevision(revision) {
  const before = revision.data.studio.graph;
  const after = studioGraph();
  const changes = [];
  for (const [a,b,key] of [[before.nodes,after.nodes,n=>n.id],
    [before.edges,after.edges,e=>JSON.stringify([e.from,e.to,e.kind])]]) {
    const old = new Map(a.map(v=>[key(v),v]));
    const next = new Map(b.map(v=>[key(v),v]));
    for (const id of new Set([...old.keys(),...next.keys()])) {
      const left = old.get(id), right = next.get(id), value = right || left;
      const title = value.title || [value.from,value.to].map(k=>
        (right ? after : before).nodes.find(n=>n.id===k)?.title).join(" → ") + " · " + value.kind;
      const fields = left && right ? Object.keys(left).filter(f=>left[f]!==right[f] &&
        (left.pinned || right.pinned || !["x","y"].includes(f))) : [];
      if (fields.length || !left || !right) changes.push(`<p class="wrap"><b>${!left ? "Added" : !right ? "Removed" : "Changed"} · ${esc(title)}</b>
        ${fields.map(f=>`<br>${esc(f)} · ${esc(left[f])} → ${esc(right[f])}`).join("")}</p>`);
    }
  }
  modal(revision.title + " → Current story", changes.join("") || "<p>No changes.</p>");
}

function files() {
  modal("Project files", `<h3>Story Atlas</h3><p>Open a Unity story or an exported proposal. Use a proposal to send edits back for review.</p>
    <div class="actions">${btn("studio:open","Open story","book")}${d.studio ? btn("studio:export","Export proposal","save","fill") : ""}</div>
    <hr><h3>Workspace</h3><p>Backups include the current story and all revisions. Open a backup to replace this workspace.</p>
    <div class="actions">${d.studio ? btn("backup","Download backup","save") : ""}${btn("import","Open backup","up")}</div>
    ${previousProject ? '<hr><h3>Previous workspace</h3>'+btn("previous","Download original","save")+(previousProject.draft?.studio?.graph ? btn("recover","Recover previous graph","book") : "") : ""}`);
}

let greeting = {format:"story-workshop/1",questGuid:"",stepId:"",speaker:"",lines:["","","",""]};
let greetingDirty = false;
function greetings() {
  return `<section class="journals"><div class="upper">Story Workshop</div><h1>NPC greetings</h1>
    <p>Write an opening for each quest state. A blank line continues directly to the NPC’s original dialogue.</p>
    <div class="box start-form"><div class="actions">${btn("loadGreeting","Open greeting","up")}${btn("saveGreeting","Download greeting","save","fill")}</div>
    <p>These lines live in a separate file. Download it before closing the page. In Unity, open <b>Tools → Game → Story Workshop</b>, select a scene NPC, choose <b>Open Draft JSON</b> and confirm its quest step.</p>
    ${greeting.speaker || greeting.questGuid ? '<p>Using the speaker and quest references from your file.</p>' : ""}
    ${["Before step","After step","Completed","Failed"].map((v,i)=>`<label>${v}<textarea rows="3" data-greeting="${i}">${esc(greeting.lines[i])}</textarea></label>`).join("")}</div></section>`;
}

async function fileInput(action) {
  const input = $("#file");
  input.value = "";
  input.onchange = async () => {
    try {
      const obj = JSON.parse(await input.files[0].text());
      if (action === "import") {
        const workspace = validateWorkspace(obj);
        if (d.studio && !confirm("Replace the current workspace, including revisions? Download a backup first to keep them.")) return;
        db = workspace;
        d = db.draft;
        page = "author";
        persist();
      } else {
        if (obj?.format !== "story-workshop/1" || !Array.isArray(obj.lines) || obj.lines.length !== 4 ||
          obj.lines.some(line=>typeof line !== "string")) throw Error("Choose a Story Workshop greeting with four lines.");
        if (greetingDirty && !confirm("Replace your unsaved greeting?")) return;
        greeting = obj;
        greetingDirty = false;
      }
      closeModal();
      render();
    } catch(error) { modal("Cannot open file",`<p>${esc(error.message)}</p>`); }
  };
  input.click();
}
async function projectNotes() {
  try {
    const result = await fetch("/story-builder/notes");
    if (!result.ok || result.redirected) throw Error();
    const entries = await result.json();
    modal("Add from Project Notes", `<p>Copy a note into this story. Later edits stay separate.</p>
      <input id="search-notes" type="search" placeholder="Find a note" aria-label="Find a note"><div class="stack" id="note-results"></div>`);
    const search = $("#search-notes");
    const show = () => {
      $("#note-results").innerHTML = entries.map((item,index)=>
        item.title.toLowerCase().includes(search.value.toLowerCase()) ? btn("note:"+index,item.title,"book") : "").join("") || "<p>No matching notes.</p>";
    };
    search.oninput = show;
    show();
    $("#note-results").onclick = event => {
      const button = event.target.closest("[data-do]");
      if (!button) return;
      event.stopPropagation();
      const note = entries[Number(button.dataset.do.slice(5))];
      page = "author";
      render();
      studioNewNode("detail");
      const form = $("#studio-create");
      form.elements.kind.value = "note";
      form.elements.kind.onchange();
      form.elements.title.value = note.title;
      form.elements.text.value = [note.summary,note.notes,note.implementation].filter(Boolean).join("\n\n");
    };
  } catch { toast("Could not load Project Notes. Check your Home session."); }
}

document.addEventListener("input",event=>{
  if (event.target.matches("[data-greeting]")) {
    greeting.lines[Number(event.target.dataset.greeting)] = event.target.value;
    greetingDirty = true;
  }
});
document.addEventListener("submit", event=>{
  if (event.target.id === "newStory") createFromForm(event);
  if (event.target.id === "revision") {
    event.preventDefault();
    const title = event.target.elements.title.value.trim();
    if (!title) return toast("Enter a revision name.");
    snapshot(title);
    closeModal();
    render();
    toast("Revision saved.");
  }
});

document.addEventListener("click",event=>{
  const button = event.target.closest("[data-do]");
  if (!button) return;
  event.preventDefault();
  const action = button.dataset.do;
  const [type,key] = action.split(":");
  if (action === "close") return closeModal();
  if (studioHasDraft() && ["snapshot","saveHome","backup","notes","studio:export","studio:read"].includes(action)) {
    closeModal();
    studioUi.tab = "node";
    render();
    $("#studio-edit")?.scrollIntoView({block:"nearest"});
    return toast("Choose Save changes on the selected node first.");
  }
  if (["page","restore","import","recover","studio:new","studio:open","studio:undo","studio:redo","studio:refresh"].includes(action) && !studioCanLeave()) return;
  if (type === "studio") return dispatchStudio(action);
  switch (type) {
    case "page":
      studioUi.formDraft = null;
      page = key;
      render();
      return;
    case "guide": return guide();
    case "files": return files();
    case "notes": return projectNotes();
    case "saveHome": return saveToHome();
    case "snapshot":
      modal("Save revision",`<form id="revision" class="col"><label>Revision name<input name="title" maxlength="120" required></label>
        <p>Return to this version or compare edits in Revisions.</p><button class="fill">Save revision</button></form>`);
      $("#revision input").focus();
      return;
    case "restore": {
      const rev = db.revs.find(r=>r.id===key);
      if (!rev || !confirm("Restore this revision? The current story will be kept in Revisions.")) return;
      checkpoint("Before restoring");
      db.parent = rev.id;
      d = db.draft = copy(rev.data);
      page = "author";
      persist();
      render();
      return;
    }
    case "compare": return compareRevision(db.revs.find(r=>r.id===key));
    case "previous": return saveFile("Previous-workspace.json",previousProject);
    case "recover":
      try {
        const old = previousProject.draft.studio;
        return studioReplace(old.graph,old.baseline ?? null);
      } catch { return toast("Could not read the graph. Download the previous workspace to keep it."); }
    case "backup": return saveFile("Story-Builder-backup.json",db);
    case "loadGreeting":
    case "import": return fileInput(action);
    case "saveGreeting":
      saveFile("Story-Workshop.json",greeting);
      greetingDirty = false;
      return;
  }
});
window.addEventListener("beforeunload", event=>{
  if (localEdits || greetingDirty || studioHasDraft()) {
    event.preventDefault();
    event.returnValue = "";
  }
});
connect();
