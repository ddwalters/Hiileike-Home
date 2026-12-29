const studioKinds = {
  world: "World", campaign: "Campaign", chapter: "Chapter", event: "Event", choice: "Choice",
  character: "Character", quest: "Quest", objective: "Objective", dialogue: "Dialogue",
  condition: "Condition", consequence: "Consequence", scene: "Scene", item: "Item", note: "Note",
};
const studioStatuses = ["idea", "draft", "planned", "implemented", "verified", "broken"];
const studioScopeKinds = new Set(["world", "campaign", "chapter"]);
const studioStoryKinds = new Set(["event", "choice"]);
const studioDetailKinds = Object.keys(studioKinds).filter((kind) => !studioScopeKinds.has(kind) && !studioStoryKinds.has(kind));
const studioIcons = {
  world: "atlas", campaign: "campaign", chapter: "book", event: "enc", choice: "branch",
  character: "cast", quest: "shield", objective: "ok", dialogue: "book", condition: "impact",
  consequence: "right", scene: "scene", item: "box", note: "edit",
};
const studioAllowedParents = {
  world: [], campaign: ["world"], chapter: ["campaign"], event: ["chapter"], choice: ["chapter"],

};
const studioDetailsParents = Object.keys(studioKinds);
const studioUi = {
  selected: null, tab: "node", scope: "", trace: false, filter: "story", scale: 1, x: 0, y: 0,
  fit: true, center: null, initial: true, activeDrag: null, cancelMount: null, formDraft: null,
};

function studioReset() {
  studioUi.cancelMount?.();
  Object.assign(studioUi, {
    selected: null, tab: "node", scope: "", trace: false, filter: "story",
    scale: 1, x: 0, y: 0, fit: true, center: null, initial: true, activeDrag: null, cancelMount: null, formDraft: null,
  });
}

const studioNode = (key) => studioGraph().nodes.find((node) => node.id === key);
const studioSelected = () => studioNode(studioUi.selected);
const studioCatalog = () => unityStory.catalog || [];
const studioLabel = (key) => studioNode(key)?.title ?? "Missing node";
const studioUpper = (word) => word[0].toUpperCase() + word.slice(1);
const studioAllowed = (kind) => studioAllowedParents[kind] ?? studioDetailsParents;
const studioChoiceList = (items, current) => items.map(([value, label]) =>
  `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`).join("");
const studioInput = (name, label, value, required = false) =>
  `<label>${esc(label)}<input name="${name}" value="${esc(value)}" maxlength="120"${required ? " required" : ""}></label>`;
const studioSelect = (name, label, items, value) =>
  `<label>${esc(label)}<select name="${name}">${studioChoiceList(items, value)}</select></label>`;
const studioStatus = (value) => `<span class="studio-status" data-status="${esc(value)}">${esc(studioUpper(value))}</span>`;
const studioPosition = (node) => [Number.isFinite(node.x) ? node.x : 0, Number.isFinite(node.y) ? node.y : 0];

function studioAncestors(node) {
  const ancestors = [];
  let parent = studioNode(node?.parent);
  while (parent && !ancestors.includes(parent)) {
    ancestors.push(parent);
    parent = studioNode(parent.parent);
  }
  return ancestors;
}

function studioContentStatus(node) {
  if (!node.asset) return node.status;
  const item = studioCatalog().find(entry => entry.key === node.asset);
  if (!item) return unityStory.catalogLive ? "broken" : node.status;
  if (item.broken) return "broken";
  return ["verified", "broken"].includes(node.status) ? node.status : "implemented";
}

function studioDependencies(graph) {
  const placed = new Map();
  const catalog = new Map(studioCatalog().map(item => [item.key, item]));
  const links = [];
  for (const node of graph.nodes) {
    if (!node.asset) continue;
    if (!placed.has(node.asset)) placed.set(node.asset, []);
    placed.get(node.asset).push(node.id);
  }
  for (const node of graph.nodes) {
    for (const key of new Set(catalog.get(node.asset)?.dependencies || [])) {
      for (const from of placed.get(key) || []) {
        if (from === node.id || graph.edges.some(edge => edge.from === from && edge.to === node.id)) continue;
        links.push({from, to: node.id, kind: "requires", label: "Unity"});
      }
    }
  }
  return links;
}

function studioSourceLabel() {
  if (!d.studio.baseline) return "Working draft";
  if (!unityStory.graph || d.studio.baseline.id !== unityStory.graph.id)
    return "Imported draft";
  if (studioSnapshot(d.studio.baseline) !== studioSnapshot(unityStory.graph))
    return "Unity changes available";
  return "Based on Unity";
}

function studioWalk(start, backwards = false, kinds = ["flow", "requires"], includeHierarchy = false) {
  const links = new Map();
  const graph = studioGraph();
  const hierarchy = includeHierarchy ? graph.nodes.filter((node) => node.parent).map((node) => ({
    from: node.parent, to: node.id, kind: "hierarchy",
  })) : [];
  const discovered = includeHierarchy ? studioDependencies(graph) : [];
  for (const edge of [...graph.edges, ...hierarchy, ...discovered]) {
    if (!kinds.includes(edge.kind)) continue;
    const source = backwards ? edge.to : edge.from;
    const target = backwards ? edge.from : edge.to;
    const row = links.get(source) || [];
    row.push(target);
    links.set(source, row);
  }
  const found = new Set();
  const pending = [...(links.get(start) || [])];
  while (pending.length) {
    const next = pending.pop();
    if (next === start || found.has(next)) continue;
    found.add(next);
    pending.push(...(links.get(next) || []));
  }
  return found;
}

function studioImpact(start, backwards = false) {
  return studioWalk(start, backwards, ["flow", "requires", "relates", "hierarchy"], true);
}

function studioVisible() {
  const nodes = studioGraph().nodes;
  return nodes.filter((node) => {
    if (studioUi.scope && node.id !== studioUi.scope && !studioAncestors(node).some((parent) => parent.id === studioUi.scope))
      return false;
    return studioUi.filter === "all" || studioScopeKinds.has(node.kind) || studioStoryKinds.has(node.kind)
      || node.id === studioUi.selected;
  });
}

function studioHasDraft() {
  return studioUi.formDraft !== null;
}

function studioCanLeave() {
  return !studioHasDraft() || confirm("Discard the unsaved changes to this node?");
}

function studioSelectNode(node, center = false, tab = "node") {
  if (studioUi.formDraft && studioUi.formDraft.id !== node.id) {
    if (!studioCanLeave()) return false;
    studioUi.formDraft = null;
  }
  studioUi.selected = node.id;
  studioUi.tab = tab;
  if (center) {
    if (!studioVisible().includes(node)) {
      studioUi.scope = "";
      if (!studioScopeKinds.has(node.kind) && !studioStoryKinds.has(node.kind)) studioUi.filter = "all";
    }
    studioUi.center = node.id;
    studioUi.fit = false;
  }
  render();
  return true;
}

function studioPath(from, to, lateral = true) {
  const [fx, fy] = studioPosition(from);
  const [tx, ty] = studioPosition(to);
  if (!lateral)
    return `M${fx} ${fy} C${fx} ${(fy + ty) / 2},${tx} ${(fy + ty) / 2},${tx} ${ty}`;
  const direction = fx > tx ? -1 : 1;
  const fromX = fx + direction * 94;
  const toX = tx - direction * 94;
  const bend = direction * Math.max(48, Math.abs(toX - fromX) * .47);
  return `M${fromX} ${fy} C${fromX + bend} ${fy},${toX - bend} ${ty},${toX} ${ty}`;
}

function studioEdgeCenter(from, to) {
  const [fx, fy] = studioPosition(from);
  const [tx, ty] = studioPosition(to);
  return { x: (fx + tx) / 2, y: (fy + ty) / 2 };
}

function studioScene(nodes) {
  const graph = studioGraph();
  const visible = new Map(nodes.map((node) => [node.id, node]));
  const selected = studioUi.selected;
  const traced = studioUi.trace ? studioImpact(selected) : new Set();
  const upstream = studioUi.trace ? studioImpact(selected, true) : new Set();
  const diagramEdges = graph.edges.concat(studioDependencies(graph)).flatMap((edge, index) =>
    visible.has(edge.from) && visible.has(edge.to) ? [{ ...edge, index }] : []);
  const relationClass = (edge) => edge.from === selected || edge.to === selected
    || (studioUi.trace && ((traced.has(edge.from) && traced.has(edge.to)) || (upstream.has(edge.from) && upstream.has(edge.to))))
    ? "studio-line-active" : "";
  const paths = `<svg class="studio-lines" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="1" height="1">
    <defs><marker id="studio-arrow" refX="7.2" refY="4" markerWidth="8" markerHeight="8" orient="auto" viewBox="0 0 8 8">
      <path d="m1 1 5 3-5 3" fill="none" stroke="context-stroke" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
    </marker></defs>
    ${nodes.filter((node) => visible.has(node.parent)).map((node) =>
      `<path data-studio-from="${esc(node.parent)}" data-studio-to="${esc(node.id)}" class="studio-line studio-line-hierarchy"
        d="${studioPath(visible.get(node.parent), node, false)}"/>`).join("")}
    ${diagramEdges.map((edge) => `<path data-studio-from="${esc(edge.from)}" data-studio-to="${esc(edge.to)}"
      class="studio-line studio-line-${esc(edge.kind)} ${relationClass(edge)}" d="${studioPath(visible.get(edge.from), visible.get(edge.to))}"
      ${edge.kind === "relates" ? "" : 'marker-end="url(#studio-arrow)"'}/>`).join("")}
    </svg>`;
  const labels = diagramEdges.filter((edge) => edge.kind === "flow" && edge.label).map((edge) => {
    const { x, y } = studioEdgeCenter(visible.get(edge.from), visible.get(edge.to));
    return `<span class="studio-branch-label" data-link-from="${esc(edge.from)}" data-link-to="${esc(edge.to)}"
      style="left:${x}px;top:${y}px">${esc(edge.label)}</span>`;
  }).join("");
  const joints = diagramEdges.filter((edge) => edge.kind === "flow" && (edge.from === selected || edge.to === selected))
    .map((edge) => {
      const { x, y } = studioEdgeCenter(visible.get(edge.from), visible.get(edge.to));
      return `<button class="studio-joint icon" data-do="studio:insert:${edge.index}" title="Insert an event between ${esc(studioLabel(edge.from))} and ${esc(studioLabel(edge.to))}"
        aria-label="Insert an event between ${esc(studioLabel(edge.from))} and ${esc(studioLabel(edge.to))}"
        data-link-from="${esc(edge.from)}" data-link-to="${esc(edge.to)}" style="left:${x}px;top:${y}px">${ico("plus")}</button>`;
    }).join("");
  const cards = nodes.map((node) => {
    const [x, y] = studioPosition(node);
    return `<article class="studio-card${selected === node.id ? " studio-card-selected" : ""}${traced.has(node.id) ? " studio-card-downstream" : ""}${upstream.has(node.id) ? " studio-card-upstream" : ""}"
      data-studio-card="${esc(node.id)}" data-kind="${esc(node.kind)}" data-importance="${node.importance}" data-status="${esc(studioContentStatus(node))}" style="left:${x}px;top:${y}px">
      <button class="studio-node" data-do="studio:select:${esc(node.id)}" aria-pressed="${selected === node.id}" title="${esc(node.title)}">
        <span class="studio-card-type">${ico(studioIcons[node.kind])}${studioKinds[node.kind]}</span>
        <strong>${esc(node.title)}</strong>
        <span class="studio-card-meta"><span class="studio-card-dot"></span>${esc(studioUpper(studioContentStatus(node)))}${node.asset ? ' <span title="Linked Unity asset">· Unity</span>' : ""}</span>
      </button>
      <button class="studio-grip icon" type="button" data-studio-drag="${esc(node.id)}" data-do="studio:pin:${esc(node.id)}"
        aria-label="${node.pinned ? "Unpin" : "Pin"} ${esc(node.title)}" aria-pressed="${node.pinned}" title="${node.pinned ? "Unpin" : "Pin"} or drag to position">${ico("pin")}</button>
    </article>`;
  }).join("");
  return paths + labels + joints + cards;
}

function studioInspector() {
  const node = studioSelected();
  const graph = studioGraph();
  if (!node) return `<aside class="studio-inspector box"><h2>Inspector</h2>
    <p>Select a node to edit its details and see what it connects to.</p>
    ${btn("studio:add", "Add a node", "plus", "fill")}</aside>`;
  const unity = studioCatalog().find((item) => item.key === node.asset);
  const parent = studioNode(node.parent);
  const incoming = studioImpact(node.id, true);
  const outgoing = studioImpact(node.id);
  const links = graph.edges.map((edge, index) => ({ ...edge, index })).filter((edge) => edge.from === node.id || edge.to === node.id);
  const children = graph.nodes.filter((child) => child.parent === node.id);
  const parents = graph.nodes.filter((candidate) => candidate !== node && studioAllowed(node.kind).includes(candidate.kind) && !studioAncestors(candidate).includes(node));
  const ordered = [node.kind === "world" ? [] : [["", "Choose location…"]], parents.map((candidate) =>
    [candidate.id, [...studioAncestors(candidate).reverse().map((item) => item.title), candidate.title].join(" / ")])].flat();
  const crumbs = studioAncestors(node).reverse().map((item) =>
    btn("studio:focus:" + item.id, item.title, "", "link studio-crumb")).join('<span aria-hidden="true">/</span>');
  const addControls = studioScopeKinds.has(node.kind)
    ? btn("studio:child", "Add " + ({ world: "campaign", campaign: "chapter", chapter: "event" })[node.kind], "plus", "fill")
    : studioStoryKinds.has(node.kind)
      ? btn("studio:next", "Add event", "plus", "fill") + btn("studio:choice", "Add choice", "", "border") +
        btn("studio:branch", node.kind === "choice" ? "Add branches" : "Turn into choice", "branch", "link")
      : node.kind === "quest" ? btn("studio:child", "Add objective", "plus", "fill") : "";
  const childList = children.length ? `<section class="studio-list-section"><h3>Contains</h3>
    <div class="studio-connections">${children.map((item) => studioNodeRow(item)).join("")}</div></section>` : "";
  const formNode = studioUi.formDraft?.id === node.id ? { ...node, ...studioUi.formDraft.values } : node;
  const details = `<form class="studio-form" id="studio-edit">
    ${studioInput("title", "Title", formNode.title, true)}
    ${node.kind === "world" ? "" : studioSelect("parent", "In", ordered, formNode.parent)}
    <label>${node.kind === "dialogue" ? "Dialogue" : "Premise or notes"}<textarea name="text" rows="4" maxlength="4000">${esc(formNode.text)}</textarea></label>
    <div class="studio-fields-pair">
      ${studioSelect("status", "Planning status", studioStatuses.map((status) => [status, studioUpper(status)]), formNode.status)}
      ${studioSelect("importance", "Importance", [1, 2, 3, 4, 5].map((i) => [String(i), String(i)]), String(formNode.importance))}
    </div>
    <p class="studio-draft-state" id="studio-draft-state" role="status"${studioHasDraft() ? "" : " hidden"}>Unsaved node changes</p>
    <div class="studio-form-actions">
      <button class="fill" type="submit">Save changes</button>${`<button type="button" data-do="studio:pin:${esc(node.id)}" class="link">${ico("pin")}${node.pinned ? "Unpin" : "Pin"}</button>`}
    </div>
  </form>
  <section class="studio-list-section"><h3>Unity content</h3>
    ${unity ? `<strong>${esc(unity.title)}</strong><small>${esc(unity.path)}</small>` :
      node.asset ? `<small class="studio-missing">${unityStory.catalogLive ? "Missing reference" : "Check in Unity"} · ${esc(node.asset)}</small>` : ""}
    <div class="studio-form-actions">${btn("studio:asset", unity ? "Change attachment" : "Attach content", "box", "border")}
    ${node.asset ? btn("studio:detach", "Detach", "", "link") : ""}</div>
  </section>
  ${childList}
  ${node.kind === "world" ? "" : `<details class="studio-list-section studio-remove"><summary>Manage node</summary>
    ${btn("studio:delete", "Delete node", "close", "link")}</details>`}`;
  const dependencies = `<section class="studio-list-section">
    <div class="studio-form-actions">${btn("studio:link", "Add link", "impact", "fill")}</div>
    <h3>Direct links <span class="studio-tally">${links.length}</span></h3>
    ${links.length ? `<div class="studio-connections">${links.map((edge) => {
      const out = edge.from === node.id;
      const other = studioNode(out ? edge.to : edge.from);
      const direction = edge.kind === "flow" ? (out ? "Continues to" : "Continues from") :
        edge.kind === "requires" ? (out ? "Required by" : "Requires") : "Related";
      return `<div class="studio-link-row">
        ${other ? studioNodeRow(other, direction) : ""}
        <button class="icon" data-do="studio:edge:${edge.index}" title="Edit link" aria-label="Edit link">${ico("edit")}</button>
        ${edge.label ? `<small>${esc(edge.label)}</small>` : ""}
      </div>`;
    }).join("")}</div>` : "<small>No direct links yet.</small>"}
  </section>
  <section class="studio-list-section"><h3>Downstream <span class="studio-tally">${outgoing.size}</span></h3>
    ${outgoing.size ? `<div class="studio-connections">${[...outgoing].map((key) => studioNodeRow(studioNode(key))).join("")}</div>` :
      "<small>No downstream nodes.</small>"}
  </section>
  <section class="studio-list-section"><h3>Upstream <span class="studio-tally">${incoming.size}</span></h3>
    ${incoming.size ? `<div class="studio-connections">${[...incoming].map((key) => studioNodeRow(studioNode(key))).join("")}</div>` :
      "<small>No upstream nodes.</small>"}
  </section>
  ${unity?.dependencies?.length ? `<section class="studio-list-section"><h3>Unity dependencies</h3><div class="studio-connections">${unity.dependencies.map((key) => {
    const item = studioCatalog().find((entry) => entry.key === key);
    return `<small title="${esc(item?.path)}">${esc(item?.title || key)}</small>`;
  }).join("")}</div></section>` : ""}`;
  return `<aside class="studio-inspector box" aria-label="Node inspector">
    <div class="studio-inspector-top">
      ${parent ? `<div class="studio-crumbs" aria-label="Node location">${crumbs}</div>` : ""}
      <div class="between"><span class="studio-node-kind">${ico(studioIcons[node.kind])}${studioKinds[node.kind]}</span>${studioStatus(studioContentStatus(node))}</div>
      <h2>${esc(node.title)}</h2>
      <div class="studio-form-actions">${addControls}${studioStoryKinds.has(node.kind) ? btn("studio:detail", "Add detail", "", "link") : ""}</div>
    </div>
    <div class="studio-tabs" aria-label="Inspector view">
      <button data-do="studio:tab:node" aria-pressed="${studioUi.tab === "node"}">Details</button>
      <button data-do="studio:tab:links" aria-pressed="${studioUi.tab === "links"}">Links <span>${links.length}</span></button>
    </div>
    <div class="studio-inspector-body">${studioUi.tab === "node" ? details : dependencies}</div>
  </aside>`;
}

function studioNodeRow(node, subtitle) {
  if (!node) return "";
  return `<button class="studio-node-row" data-do="studio:focus:${esc(node.id)}">${ico(studioIcons[node.kind])}
    <span><strong>${esc(node.title)}</strong><small>${esc(subtitle || studioKinds[node.kind])}</small></span>
    ${ico("right")}</button>`;
}

function author() {
  const graph = studioGraph();
  if (studioUi.initial && !studioSelected()) {
    const incoming = new Set(graph.edges.filter((edge) => edge.kind === "flow").map((edge) => edge.to));
    const entry = graph.nodes.find((node) => studioStoryKinds.has(node.kind) && !incoming.has(node.id)) ?? graph.nodes[0];
    if (entry) {
      studioUi.selected = entry.id;
      studioUi.center = entry.id;
      studioUi.fit = false;
    }
  }
  const nodes = studioVisible();
  const scopes = graph.nodes.filter((node) => studioScopeKinds.has(node.kind)).map((node) => [node.id,
    `${"· ".repeat(studioAncestors(node).length)}${node.title}`]);
  const placed = new Set(graph.nodes.map((node) => node.asset).filter(Boolean));
  const unplaced = studioCatalog().filter((item) => !placed.has(item.key)).length;
  return `<section class="studio" aria-label="Story Atlas">
    <header class="studio-heading pagehead">
      <div class="studio-heading-title"><span class="upper">Story Atlas · ${studioSourceLabel()}</span><h1>${esc(graph.title)}</h1></div>
      <div class="studio-buttons">
        ${btn("studio:new", "New story", "plus")}
        ${btn("studio:open", "Open story", "book")}
        ${btn("studio:export", "Export proposal", "save")}
        ${btn("studio:read", "Read through", "play", "fill")}
      </div>
    </header>
    <div class="studio-workspace">
      <section class="studio-graph box" aria-label="Story graph">
        <div class="studio-toolbar">
          ${btn("studio:add", "Add node", "plus", "fill")}
          <div class="studio-toolbar-divider"></div>
          ${btn("studio:undo", "Undo", "history", "icon studio-history")}
          ${btn("studio:redo", "Redo", "history", "icon studio-history studio-redo")}
          <label class="studio-scope-label"><span class="studio-sr">Graph scope</span>
            <select id="studio-scope">${studioChoiceList([["", "Entire story"], ...scopes], studioUi.scope)}</select>
          </label>
          <div class="studio-toolbar-end">
            <button class="border" data-do="studio:filter" aria-pressed="${studioUi.filter === "all"}" title="Show detail nodes">Details</button>
            <button class="border" data-do="studio:trace" aria-pressed="${studioUi.trace}" title="Highlight upstream and downstream" ${studioSelected() ? "" : " disabled"}>${ico("impact")} Trace</button>
            ${btn("studio:unplaced", `Unplaced${unplaced ? ` (${unplaced})` : ""}`, "box")}
          </div>
        </div>
        <div class="studio-viewport" id="studio-viewport" tabindex="0"
          aria-label="Story graph canvas. Drag the background to pan and use the mouse wheel to zoom.">
          <div class="studio-world" id="studio-world">${studioScene(nodes)}</div>
          ${nodes.length ? "" : '<div class="studio-empty"><h2>Begin your story</h2><p>Add a world to start organizing your campaign.</p>' + btn("studio:add", "Add a world", "plus", "fill") + "</div>"}
          <div class="studio-canvas-controls">
            <div class="studio-zoom" role="group" aria-label="Zoom">
              <button data-do="studio:zoomout" title="Zoom out" aria-label="Zoom out">−</button>
              <output id="studio-zoom">100%</output>
              <button data-do="studio:zoomin" title="Zoom in" aria-label="Zoom in">+</button>
            </div>
            ${btn("studio:fit", "Fit view", "", "border")}
            ${btn("studio:auto", "Auto layout", "", "border")}
            ${btn("studio:find", "Find node", "", "border")}
          </div>
        </div>
        <footer class="studio-graph-foot">
          <span>${nodes.length} of ${graph.nodes.length} nodes</span>
          <div class="studio-legend" aria-label="Link types"><span>Flow</span><span>Requires</span><span>Relates</span></div>
          <span class="studio-gesture">Wheel to zoom · Drag to pan</span>
        </footer>
      </section>
      ${studioInspector()}
    </div>
  </section>`;
}

function studioTransform() {
  const viewport = $("#studio-viewport");
  const world = $("#studio-world");
  if (!viewport || !world) return;
  world.style.transform = `translate(${studioUi.x}px, ${studioUi.y}px) scale(${studioUi.scale})`;
  const size = Math.max(13, 24 * studioUi.scale);
  viewport.style.backgroundSize = `${size}px ${size}px`;
  viewport.style.backgroundPosition = `${studioUi.x}px ${studioUi.y}px`;
  viewport.dataset.semantic = studioUi.scale < .48 ? "overview" : studioUi.scale < .8 ? "compact" : "detail";
  $("#studio-zoom").textContent = `${Math.round(studioUi.scale * 100)}%`;
}

function studioFit() {
  const viewport = $("#studio-viewport");
  if (!viewport) return;
  const { width, height } = viewport.getBoundingClientRect();
  const points = studioVisible().map(studioPosition);
  if (!points.length) return;
  const left = Math.min(...points.map((p) => p[0])) - 114;
  const right = Math.max(...points.map((p) => p[0])) + 114;
  const top = Math.min(...points.map((p) => p[1])) - 57;
  const bottom = Math.max(...points.map((p) => p[1])) + 57;
  studioUi.scale = Math.max(.16, Math.min(1, (width - 64) / (right - left), (height - 108) / (bottom - top)));
  studioUi.x = width / 2 - studioUi.scale * (left + right) / 2;
  studioUi.y = (height - 30) / 2 - studioUi.scale * (top + bottom) / 2;
  studioUi.fit = false;
  studioTransform();
}

function studioZoom(factor, x, y) {
  const next = Math.max(.16, Math.min(2, studioUi.scale * factor));
  const ratio = next / studioUi.scale;
  studioUi.x = x - (x - studioUi.x) * ratio;
  studioUi.y = y - (y - studioUi.y) * ratio;
  studioUi.scale = next;
  studioTransform();
}

function mountAuthor() {
  studioUi.cancelMount?.();
  const viewport = $("#studio-viewport");
  if (!viewport) return;
  const newController = new AbortController();
  studioUi.cancelMount = () => newController.abort();
  const signal = newController.signal;
  const center = studioNode(studioUi.center);
  if (center) {
    studioUi.center = null;
    const [x, y] = studioPosition(center);
    studioUi.scale = studioUi.initial ? .84 : Math.max(studioUi.scale, .85);
    const anchorX = studioUi.initial && viewport.clientWidth > 500 ? .28 : .5;
    const anchorY = studioUi.initial && viewport.clientHeight > 570 ? .55 : .5;
    studioUi.x = viewport.clientWidth * anchorX - x * studioUi.scale;
    studioUi.y = (viewport.clientHeight - 42) * anchorY - y * studioUi.scale;
  }
  if (studioUi.fit) studioFit();
  studioUi.initial = false;
  studioTransform();
  const listen = (target, type, fn, options = {}) => target?.addEventListener(type, fn, { signal, ...options });
  listen($("#studio-scope"), "change", (event) => {
    studioUi.scope = event.currentTarget.value;
    studioUi.fit = true;
    render();
  });
  const details = $("#studio-edit");
  const trackDetails = () => {
    const node = studioSelected();
    const changed = [...new FormData(details)].filter(([key, value]) => String(node[key]) !== value);
    studioUi.formDraft = changed.length ? { id: node.id, values: Object.fromEntries(changed) } : null;
    $("#studio-draft-state").hidden = !changed.length;
  };
  listen(details, "input", trackDetails);
  listen(details, "change", trackDetails);
  listen(details, "submit", studioUpdateNode);
  listen(viewport, "wheel", (event) => {
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const direction = event.deltaY < 0 ? 1 : -1;
    studioZoom(direction > 0 ? 1.13 : 1 / 1.13, event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  listen(viewport, "pointerdown", (event) => {
    const grip = event.target.closest("[data-studio-drag]");
    if (event.button !== 0 || (!grip && event.target.closest("button, .studio-card"))) return;
    const node = studioNode(grip?.dataset.studioDrag);
    const target = grip || viewport;
    target.setPointerCapture(event.pointerId);
    studioUi.activeDrag = {
      x: event.clientX, y: event.clientY, left: node?.x ?? studioUi.x, top: node?.y ?? studioUi.y,
      node, target, moved: false, pointer: event.pointerId,
    };
  });
  listen(viewport, "pointermove", (event) => {
    const drag = studioUi.activeDrag;
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    viewport.classList.add("studio-dragging");
    if (drag.node) {
      const next = {
        ...drag.node,
        x: Math.round(drag.left + dx / studioUi.scale), y: Math.round(drag.top + dy / studioUi.scale),
      };
      const card = drag.target.closest("[data-studio-card]");
      card.style.left = `${next.x}px`;
      card.style.top = `${next.y}px`;
      for (const line of viewport.querySelectorAll("[data-studio-from]")) {
        const { studioFrom: from, studioTo: to } = line.dataset;
        if (from !== next.id && to !== next.id) continue;
        line.setAttribute("d", studioPath(from === next.id ? next : studioNode(from),
          to === next.id ? next : studioNode(to), !line.classList.contains("studio-line-hierarchy")));
      }
      for (const marker of viewport.querySelectorAll("[data-link-from]")) {
        const { linkFrom: from, linkTo: to } = marker.dataset;
        if (from !== next.id && to !== next.id) continue;
        const { x, y } = studioEdgeCenter(from === next.id ? next : studioNode(from),
          to === next.id ? next : studioNode(to));
        marker.style.left = `${x}px`;
        marker.style.top = `${y}px`;
      }
      drag.next = next;
    } else {
      studioUi.x = drag.left + dx;
      studioUi.y = drag.top + dy;
      studioTransform();
    }
  });
  const finish = (event) => {
    const drag = studioUi.activeDrag;
    if (!drag || drag.pointer !== event.pointerId) return;
    studioUi.activeDrag = null;
    viewport.classList.remove("studio-dragging");
    if (drag.next) {
      if (event.type === "pointerup") {
        Object.assign(drag.node, { x: drag.next.x, y: drag.next.y, pinned: true });
        if (!studioHasDraft()) studioUi.selected = drag.node.id;
        studioChanged();
      }
      render();
    }
  };
  listen(viewport, "pointerup", finish);
  listen(viewport, "pointercancel", finish);
  listen(viewport, "keydown", (event) => {
    if (event.target !== viewport) return;
    const movements = { ArrowLeft: [45, 0], ArrowRight: [-45, 0], ArrowUp: [0, 45], ArrowDown: [0, -45] };
    const move = movements[event.key];
    if (move) {
      event.preventDefault();
      studioUi.x += move[0];
      studioUi.y += move[1];
      studioTransform();
    } else if (event.key === "+" || event.key === "=" || event.key === "-") {
      event.preventDefault();
      studioZoom(event.key === "-" ? .82 : 1.22, viewport.clientWidth / 2, viewport.clientHeight / 2);
    }
  });
}

function studioUpdateNode(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const node = studioSelected();
  const title = data.get("title").trim();
  if (!title) {
    form.elements.title.setCustomValidity("Enter a node title.");
    form.elements.title.oninput = () => form.elements.title.setCustomValidity("");
    form.reportValidity();
    return;
  }
  const next = {
    title, parent: data.get("parent") ?? "", text: data.get("text").trim(), status: data.get("status"),
    importance: Number(data.get("importance")),
  };
  if (node.kind !== "world" && !next.parent) return toast("Choose a parent for this node.");
  if (next.parent === node.id || studioAncestors(studioNode(next.parent)).some((parent) => parent.id === node.id))
    return toast("A node cannot contain itself.");
  const previousParent = node.parent;
  if (next.parent !== previousParent) {
    node.parent = next.parent;
    const badFlow = studioGraph().edges.filter((edge) => edge.kind === "flow").some((edge) =>
      !studioSameCampaign(studioNode(edge.from), studioNode(edge.to)));
    node.parent = previousParent;
    if (badFlow) return toast("Remove cross-campaign flow links before moving this node.");
  }
  Object.assign(node, next);
  const graph = studioGraph();
  if (node.kind === "world" && graph.nodes.filter((item) => item.kind === "world").length === 1) graph.title = title;
  const draft = studioUi.formDraft;
  if (!studioChanged()) {
    if (draft) {
      studioUi.selected = node.id;
      studioUi.formDraft = draft;
      render();
    }
    return;
  }
  studioUi.formDraft = null;
  render();
  toast("Node updated.");
}

function studioSameCampaign(a, b) {
  const key = (node) => studioAncestors(node).find((ancestor) => ancestor.kind === "campaign")?.id;
  if (!a || !b || !studioStoryKinds.has(a.kind) || !studioStoryKinds.has(b.kind)) return false;
  return Boolean(key(a) && key(a) === key(b));
}

function studioNewNode(mode = "new", edgeIndex, attachment) {
  const graph = studioGraph();
  const edge = graph.edges[edgeIndex];
  const current = edge ? studioNode(edge.from) : studioSelected();
  const child = { world: "campaign", campaign: "chapter", chapter: "event", quest: "objective" };
  const natural = graph.nodes.length === 0 ? "world" : child[current?.kind] ?? "event";
  const defaultKind = mode === "insert" || mode === "next" ? "event" :
    mode === "choice" ? "choice" : mode === "detail" ? "dialogue" : mode === "asset"
      ? Object.keys(studioKinds).find((kind) => kind === String(attachment.kind).toLowerCase()) || "item" : natural;
  const available = Object.keys(studioKinds).filter((kind) => kind !== "world" || !graph.nodes.some((node) => node.kind === "world"));
  const nodeKinds = mode === "detail" ? studioDetailKinds :
    ["choice", "next", "insert", "child"].includes(mode) ? [defaultKind] : available;
  const label = mode === "insert" ? "Insert an event" : mode === "choice" ? "Add a choice" :
    mode === "next" ? "Add a following event" : mode === "asset" ? "Place Unity content" :
      mode === "detail" ? "Add a story detail" : "Add a node";
  const chosenKind = nodeKinds.includes(defaultKind) ? defaultKind : nodeKinds[0];
  modal(label, `<form class="studio-form" id="studio-create">
    ${edge ? `<p class="studio-insert-route">${esc(studioLabel(edge.from))} ${ico("right")} ${esc(studioLabel(edge.to))}</p>` : ""}
    ${studioSelect("kind", "Kind", nodeKinds.map((kind) => [kind, studioKinds[kind]]), chosenKind)}
    <div id="studio-create-parent"></div>
    ${studioInput("title", "Title", attachment?.title ?? "", true)}
    <label>Premise or notes<textarea name="text" rows="4" maxlength="4000">${esc(attachment?.summary ?? "")}</textarea></label>
    ${studioSelect("status", "Status", studioStatuses.map((status) => [status, studioUpper(status)]), attachment ? (attachment.broken ? "broken" : "implemented") : "idea")}
    <div class="studio-form-actions"><button type="submit" class="fill">${mode === "insert" ? "Insert event" : "Create node"}</button></div>
  </form>`);
  const form = $("#studio-create");
  const parentField = $("#studio-create-parent");
  let defaultParent = mode === "insert" || mode === "next" || mode === "choice" ? current?.parent : current?.id;
  const refreshParent = () => {
    const kind = form.elements.kind.value;
    const allowed = studioAllowed(kind);
    if (kind === "world") {
      parentField.innerHTML = "";
      return;
    }
    const parents = graph.nodes.filter((node) => allowed.includes(node.kind)).map((node) => [node.id, node.title]);
    if (!parents.some(([value]) => value === defaultParent)) {
      defaultParent = studioAncestors(current).find((node) => allowed.includes(node.kind))?.id || parents[0]?.[0] || "";
    }
    if (["insert", "next", "choice"].includes(mode)) {
      parentField.innerHTML = `<input type="hidden" name="parent" value="${esc(defaultParent)}"><span class="small">In ${esc(studioLabel(defaultParent))}</span>`;
    } else {
      parentField.innerHTML = studioSelect("parent", "In", parents.length ? parents : [["", "Create a parent node first"]], defaultParent);
    }
  };
  form.elements.kind.onchange = refreshParent;
  refreshParent();
  form.elements.title.focus();
  form.onsubmit = (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const kind = data.get("kind");
    const title = data.get("title").trim();
    const parent = data.get("parent") || "";
    if (!title) return toast("Enter a node title.");
    if (kind === "world" && graph.nodes.some((item) => item.kind === "world")) return toast("This graph already has a world.");
    if (kind !== "world" && !parent) return toast("Create a parent for this node first.");
    const original = studioNode(parent);
    const siblings = graph.nodes.filter((node) => node.parent === parent);
    const flow = mode === "choice" || mode === "next";
    const prev = flow ? current : original;
    let [x, y] = prev ? studioPosition(prev) : [-250, 0];
    x += 250;
    if (edge) {
      const [fx, fy] = studioPosition(current);
      const [tx, ty] = studioPosition(studioNode(edge.to));
      x = Math.round((fx + tx) / 2);
      y = Math.round((fy + ty) / 2);
    } else if (mode === "choice") {
      const branches = graph.edges.filter((link) => link.kind === "flow" && link.from === current.id).length;
      y += branches === 0 ? 0 : (branches % 2 ? 1 : -1) * 150 * Math.ceil(branches / 2);
    } else if (!flow && siblings.length && studioScopeKinds.has(kind)) {
      y = Math.max(...siblings.map((sibling) => studioPosition(sibling)[1])) + 150;
    }
    while (graph.nodes.some((node) => Math.abs(node.x - x) < 198 && Math.abs(node.y - y) < 103)) y += 150;
    const node = {
      id: uid(), kind, title, text: data.get("text").trim(), parent, status: data.get("status"),
      asset: attachment?.key || "", passage: "", importance: kind === "choice" ? 5 : 3, pinned: false, x, y,
    };
    if (!graph.nodes.length && kind === "world") graph.title = title;
    graph.nodes.push(node);
    if (edge) graph.edges.splice(edgeIndex, 1,
      { from: edge.from, to: node.id, kind: "flow", label: edge.label },
      { from: node.id, to: edge.to, kind: "flow", label: "" });
    else if (flow) graph.edges.push({ from: current.id, to: node.id, kind: "flow", label: mode === "choice" ? title : "" });
    if (!studioChanged()) return;
    closeModal();
    studioUi.formDraft = null;
    studioSelectNode(node, true);
  };
}

function studioEditLink(index) {
  const graph = studioGraph();
  const existing = graph.edges[index];
  const current = studioLinkAnchor(existing);
  if (!current) return;
  const label = existing ? "Edit link" : "Add link";
  modal(label, `<form id="studio-link" class="studio-form">
    <p class="studio-link-anchor">Selected node <strong>${esc(current.title)}</strong></p>
    ${studioSelect("kind", "Type", [["flow", "Flow"], ["requires", "Requires"], ["relates", "Relates"]], existing?.kind ?? (studioStoryKinds.has(current.kind) ? "flow" : "requires"))}
    ${studioSelect("direction", "Direction", [["out", "From this node"], ["in", "Into this node"]], existing?.to === current.id ? "in" : "out")}
    <div id="studio-link-target"></div>
    <p class="studio-link-hint" id="studio-link-hint"></p>
    ${studioInput("label", "Link label", existing?.label || "")}
    <div class="studio-form-actions"><button type="submit" class="fill">Save link</button>
      ${existing ? `<button type="button" id="studio-link-delete" class="link">Remove link</button>` : ""}</div>
  </form>`);
  const form = $("#studio-link");
  const targetField = $("#studio-link-target");
  const hint = $("#studio-link-hint");
  let target = existing ? (existing.from === current.id ? existing.to : existing.from) : "";
  const updateHint = () => {
    const other = studioNode(form.elements.target.value)?.title || "the other node";
    const [from, to] = form.elements.direction.value === "out" ? [current.title, other] : [other, current.title];
    const phrases = { flow: " continues to ", requires: " is required by ", relates: " relates to " };
    hint.textContent = from + phrases[form.elements.kind.value] + to;
  };
  const choices = () => {
    const kind = form.elements.kind.value;
    const any = graph.nodes.filter((node) => node.id !== current.id && (kind !== "flow" || studioSameCampaign(current, node)));
    const options = any.map((item) => {
      const location = studioAncestors(item).reverse().map((ancestor) => ancestor.title);
      return [item.id, [...location, item.title].join(" / ") + " · " + studioKinds[item.kind]];
    });
    targetField.innerHTML = studioSelect("target", "Other node",
      [["", options.length ? "Choose a node…" : "No eligible nodes"], ...options], target);
    form.elements.target.onchange = updateHint;
    updateHint();
  };
  form.elements.kind.onchange = () => {
    target = form.elements.target.value;
    choices();
  };
  form.elements.direction.onchange = updateHint;
  choices();
  form.onsubmit = (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const other = studioNode(data.get("target"));
    const kind = data.get("kind");
    if (!other) return toast("Choose a node to link.");
    const out = data.get("direction") === "out";
    const from = out ? current.id : other.id;
    const to = out ? other.id : current.id;
    const duplicate = graph.edges.some((edge, i) => i !== index && edge.kind === kind &&
      edge.from === from && edge.to === to);
    if (duplicate) return toast("These nodes already have that link.");
    if (kind !== "relates") {
      const remaining = existing ? graph.edges.splice(index, 1) : [];
      const loop = studioWalk(to).has(from);
      if (existing) graph.edges.splice(index, 0, ...remaining);
      if (loop) return toast("That link would create a cycle.");
    }
    const edge = { from, to, kind, label: data.get("label").trim() };
    if (existing) graph.edges.splice(index, 1, edge);
    else graph.edges.push(edge);
    if (!studioChanged()) return;
    closeModal();
    studioUi.tab = "links";
    render();
  };
  const remove = $("#studio-link-delete");
  if (remove) remove.onclick = () => {
    graph.edges.splice(index, 1);
    if (!studioChanged()) return;
    closeModal();
    render();
  };
}

function studioLinkAnchor(edge) {
  const current = studioSelected();
  if (!edge || current && (edge.from === current.id || edge.to === current.id)) return current;
  return studioNode(edge.from);
}

function studioItemPicker(mode) {
  const graph = studioGraph();
  const node = studioSelected();
  const placed = new Set(graph.nodes.map((item) => item.asset).filter(Boolean));
  const catalog = studioCatalog();
  if (!catalog.length) {
    const hint = unityStory.catalogLive
      ? "Save a character, quest, conversation or scene under <b>Assets/_Game</b>. Rescan in Story Atlas, then refresh the browser after saving your draft."
      : "This workspace has no Unity content index. Open your plan in <b>Tools → Game → Story Atlas</b> in Unity. Use <b>Unplaced</b> there to attach saved content.";
    modal("Unity content", `<p>${hint}</p><p>You can keep planning here with <b>Add detail</b> on any event.</p>${btn("close","Got it","ok","fill")}`);
    return;
  }
  const items = mode === "unplaced" ? catalog.filter((item) => !placed.has(item.key)) : catalog;
  const heading = mode === "unplaced" ? "Unplaced Unity content" : "Attach Unity content";
  modal(heading, `<div class="studio-picker">
    ${mode === "unplaced" ? "<p>Place an asset as a new node or attach it to the current selection.</p>" : ""}
    <div class="studio-picker-filter"><label><span class="studio-sr">Search Unity content</span>
      <input id="studio-picker-query" type="search" placeholder="Search content"></label>
      ${studioSelect("kind", "Kind", [["", "All types"], ...[...new Set(items.map((item) => item.kind))].sort().map((kind) => [kind, kind])], "")}</div>
    <div class="studio-picker-list" id="studio-picker-list"></div>
    <div class="studio-form-actions" id="studio-picker-actions" hidden>
      ${node ? '<button type="button" id="studio-picker-attach" class="fill">Attach to selected node</button>' : ""}
      ${mode === "unplaced" ? '<button type="button" id="studio-picker-place" class="border">Create a linked node</button>' : ""}
    </div>
  </div>`);
  let selected = null;
  const query = $("#studio-picker-query");
  const kind = $("#modal .studio-picker-filter select");
  const list = $("#studio-picker-list");
  const actions = $("#studio-picker-actions");
  const refresh = () => {
    const text = query.value.trim().toLowerCase();
    const filtered = items.filter((item) => {
      return (!kind.value || item.kind === kind.value) && [item.title, item.path, item.summary]
        .some((value) => (value ?? "").toLowerCase().includes(text));
    });
    if (!filtered.includes(selected)) selected = null;
    list.innerHTML = filtered.length ? filtered.map((item) => `<button type="button" class="studio-asset-row"
      data-studio-item="${esc(item.key)}" aria-pressed="${selected === item}">
      ${ico(item.broken ? "warn" : "box")} <span><strong>${esc(item.title)}</strong><small>${esc(item.kind)} · ${esc(item.path)}</small>
      ${selected === item && item.summary ? `<small>${esc(item.summary)}</small>` : ""}</span></button>`).join("") :
      `<p>${!items.length && mode === "unplaced" ? "All available Unity content is placed." : "No matching Unity content."}</p>`;
    actions.hidden = !selected;
  };
  query.oninput = kind.onchange = refresh;
  list.onclick = (event) => {
    const trigger = event.target.closest("[data-studio-item]");
    if (!trigger) return;
    selected = items.find((item) => item.key === trigger.dataset.studioItem);
    refresh();
    const row = [...list.querySelectorAll("[data-studio-item]")].find((item) => item.dataset.studioItem === selected.key);
    row?.focus({ preventScroll: true });
  };
  const attach = $("#studio-picker-attach");
  const place = $("#studio-picker-place");
  if (attach) attach.onclick = () => {
    if (!selected) return;
    node.asset = selected.key;
    node.status = selected.broken ? "broken" : "implemented";
    closeModal();
    studioChanged();
    render();
  };
  if (place) place.onclick = () => {
    if (selected && studioCanLeave()) studioNewNode("asset", undefined, selected);
  };
  refresh();
  query.focus();
}

function studioFind() {
  modal("Find a node", `<div class="studio-picker">
    <label><span class="studio-sr">Find a node by title</span><input type="search" id="studio-find-query" placeholder="Search titles or kinds"></label>
    <div class="studio-picker-list studio-connections" id="studio-find-list"></div></div>`);
  const query = $("#studio-find-query");
  const list = $("#studio-find-list");
  const search = () => {
    const value = query.value.trim().toLowerCase();
    const matches = studioGraph().nodes.filter((node) => `${node.title} ${node.kind}`.toLowerCase().includes(value));
    list.innerHTML = matches.map((node) => studioNodeRow(node,
      `${studioKinds[node.kind]}${node.parent ? " · " + studioLabel(node.parent) : ""}`)).join("") || "<p>No matching nodes.</p>";
  };
  query.oninput = search;
  query.focus();
  search();
}

function studioDelete(node) {
  const graph = studioGraph();
  const descendants = graph.nodes.filter((child) => studioAncestors(child).includes(node));
  const ids = new Set([node.id, ...descendants.map((child) => child.id)]);
  const edges = graph.edges.filter((edge) => ids.has(edge.from) || ids.has(edge.to));
  modal("Delete " + node.title, `<p>Remove this node${descendants.length ? ` and its ${descendants.length} contained nodes` : ""}
    ${edges.length ? ` with ${edges.length} connected links` : ""} from the graph?</p>
    ${ids.has(studioUi.formDraft?.id) ? "<p>Unsaved node changes will be discarded.</p>" : ""}
    <div class="studio-form-actions">${btn("close", "Cancel", "", "border")}
    <button id="studio-confirm-delete" type="button" class="fill">Delete ${ids.size === 1 ? "node" : ids.size + " nodes"}</button></div>`);
  $("#studio-confirm-delete").onclick = () => {
    graph.nodes = graph.nodes.filter((item) => !ids.has(item.id));
    graph.edges = graph.edges.filter((edge) => !ids.has(edge.from) && !ids.has(edge.to));
    studioUi.selected = node.parent || null;
    if (ids.has(studioUi.formDraft?.id)) studioUi.formDraft = null;
    if (ids.has(studioUi.scope)) studioUi.scope = "";
    closeModal();
    studioChanged();
    render();
  };
}

function studioAction(action) {
  const [, type, ...parts] = action.split(":");
  const target = parts.join(":");
  const selected = studioSelected();
  switch (type) {
    case "select":
    case "focus": {
      const node = studioNode(target);
      if (!node) return;
      if (studioSelectNode(node, type === "focus") && type === "focus" && $("#modal")?.open) closeModal();
      return;
    }
    case "tab":
      studioUi.tab = target;
      render();
      return;
    case "filter":
      studioUi.filter = studioUi.filter === "all" ? "story" : "all";
      render();
      return;
    case "trace":
      if (selected) {
        studioUi.trace = !studioUi.trace;
        if (studioUi.trace) {
          studioUi.tab = "links";
          studioUi.filter = "all";
        }
        render();
      }
      return;
    case "zoomin":
    case "zoomout": {
      const viewport = $("#studio-viewport");
      if (viewport) studioZoom(type === "zoomin" ? 1.24 : 1 / 1.24, viewport.clientWidth / 2, viewport.clientHeight / 2);
      return;
    }
    case "fit":
      studioFit();
      return;
    case "auto":
      for (const node of studioGraph().nodes) node.pinned = false;
      studioUi.fit = true;
      studioChanged();
      render();
      return;
    case "find":
      studioFind();
      return;
    case "add":
      if (studioCanLeave()) studioNewNode();
      return;
    case "insert":
      if (studioGraph().edges[Number(target)]?.kind === "flow" && studioCanLeave()) studioNewNode(type, Number(target));
      return;
    case "child":
    case "next":
    case "choice":
    case "detail":
      if (selected && studioCanLeave()) studioNewNode(type);
      return;
    case "branch":
      if (selected) studioBranch(selected);
      return;
    case "link":
    case "edge":
      studioEditLink(type === "edge" ? Number(target) : undefined);
      return;
    case "pin": {
      const node = studioNode(target);
      if (node) {
        node.pinned = !node.pinned;
        studioChanged();
        render();
      }
      return;
    }
    case "asset":
    case "unplaced":
      if (selected || type === "unplaced") studioItemPicker(type);
      return;
    case "detach":
      if (selected) {
        selected.asset = "";
        if (["verified", "implemented", "broken"].includes(selected.status)) selected.status = "draft";
        studioChanged();
        render();
      }
      return;
    case "delete":
      if (selected && selected.kind !== "world") studioDelete(selected);
      return;
  }
}

function studioBranch(node) {
  const convert = node.kind !== "choice";
  const graph = studioGraph();
  const existing = graph.edges.some((edge) => edge.kind === "flow" && edge.from === node.id);
  modal(convert ? "Turn event into a choice" : "Add two branches", `<form class="studio-form" id="studio-branch">
    <p>${convert ? "Convert " + esc(node.title) + " into a choice and add two paths." :
      "Add two paths from " + esc(node.title) + "."} ${existing ? "Existing paths will remain available." : ""}</p>
    ${studioInput("first", "First branch", "", true)}
    ${studioInput("second", "Second branch", "", true)}
    <div class="studio-form-actions"><button class="fill" type="submit">Create branches</button></div>
  </form>`);
  const form = $("#studio-branch");
  form.elements.first.focus();
  form.onsubmit = (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const titles = [data.get("first").trim(), data.get("second").trim()];
    if (titles.some((title) => !title)) return toast("Enter both branch names.");
    if (convert) {
      node.kind = "choice";
      node.importance = 5;
    }
    const [x, y] = studioPosition(node);
    for (const [index, title] of titles.entries()) {
      const child = {
        id: uid(), kind: "event", title, parent: node.parent, text: "", status: "idea", asset: "",
        passage: "", importance: 3, pinned: false, x: x + 250, y: y + index * 150,
      };
      while (graph.nodes.some((item) => Math.abs(item.x - child.x) < 198 && Math.abs(item.y - child.y) < 103)) child.y += 150;
      graph.nodes.push(child);
      graph.edges.push({ from: node.id, to: child.id, kind: "flow", label: title });
    }
    if (!studioChanged()) return;
    closeModal();
    studioUi.tab = "links";
    render();
  };
}
