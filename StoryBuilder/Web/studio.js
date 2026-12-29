let studioOwner, studioLast;
const studioUndo = [], studioRedo = [];

function validateStoryGraph(g) {
  const invalid = message => { throw Error(message); };
  if (!g || g.format !== "story-graph/1" || typeof g.id !== "string" || !g.id ||
      typeof g.title !== "string" || !g.title.trim() || !Array.isArray(g.nodes) || !Array.isArray(g.edges) ||
      g.nodes.length > 5000 || g.edges.length > 20000) invalid("Select a Story Atlas JSON file with a valid title and nodes.");
  const nodes = new Map(g.nodes.map(n => [n.id,n]));
  if (nodes.size !== g.nodes.length || g.nodes.filter(n=>n.kind==="world").length!==1)
    invalid("A story needs one world and unique node IDs.");
  for (const n of g.nodes) {
    if (![n.id,n.kind,n.title,n.parent,n.text,n.asset,n.passage].every(v=>typeof v==="string") ||
        !n.title.trim() || !n.id.trim() || !Object.hasOwn(studioKinds,n.kind) ||
        !studioStatuses.includes(n.status) || !Number.isInteger(n.importance) || n.importance<1 || n.importance>5 ||
        typeof n.pinned!=="boolean" || !Number.isFinite(n.x) || !Number.isFinite(n.y)) invalid("Invalid story node.");
    if (n.kind==="world" ? n.parent : !studioAllowed(n.kind).includes(nodes.get(n.parent)?.kind))
      invalid("Invalid parent for "+n.title);
    const ancestors = new Set();
    for (let p=n; p; p=nodes.get(p.parent)) {
      if (ancestors.has(p.id)) invalid("Circular parent in "+n.title);
      ancestors.add(p.id);
    }
  }
  const unique=new Set();
  for(const edge of g.edges) {
    const a=nodes.get(edge.from), b=nodes.get(edge.to);
    const key=JSON.stringify([edge.from,edge.to,edge.kind]);
    if(!a||!b||a===b||unique.has(key)||!["flow","requires","relates"].includes(edge.kind)||typeof edge.label!=="string")
      invalid("A story link is missing, invalid or duplicated.");
    if(edge.kind==="flow" && (!studioStoryKinds.has(a.kind) || !studioStoryKinds.has(b.kind) ||
      nodes.get(a.parent).parent!==nodes.get(b.parent).parent)) invalid("Progression must stay inside a campaign.");
    unique.add(key);
  }
  studioDepths(g,g.edges.filter(e=>e.kind!=="relates"));
  return g;
}
function studioDepths(graph, edges) {
  const degree=new Map(), next=new Map(), depth=new Map();
  for(const n of graph.nodes) {
    degree.set(n.id,0);
    depth.set(n.id,0);
    next.set(n.id,[]);
  }
  for(const e of edges) {
    degree.set(e.to,degree.get(e.to)+1);
    next.get(e.from).push(e.to);
  }
  const queue=graph.nodes.filter(n=>!degree.get(n.id)).map(n=>n.id);
  for(const id of queue) {
    for(const child of next.get(id)) {
      depth.set(child, Math.max(depth.get(child), depth.get(id)+1));
      degree.set(child,degree.get(child)-1);
      if(!degree.get(child)) queue.push(child);
    }
  }
  if(queue.length!==graph.nodes.length)throw Error("This would create a circular dependency.");
  return depth;
}
function studioArrange(g) {
  const depths=studioDepths(g,g.edges.filter(e=>e.kind==="flow"));
  const nodes=new Map(g.nodes.map(n=>[n.id,n]));
  const placed=g.nodes.filter(n=>n.pinned);
  function place(n,x,y,step=150) {
    if(n.pinned)return;
    while(placed.some(other=>Math.abs(other.x-x)<229 && Math.abs(other.y-y)<124)) y+=step;
    Object.assign(n,{x,y});
    placed.push(n);
  }
  const eventNodes=g.nodes.filter(n=>studioStoryKinds.has(n.kind));
  const anchors=new Map();
  for(const n of eventNodes){
    place(n,depths.get(n.id)*250,0);
    for(let p=nodes.get(n.parent);p;p=nodes.get(p.parent)) anchors.set(p.id,Math.min(anchors.get(p.id)??Infinity,n.x));
  }
  const bottom=Math.max(0,...eventNodes.map(n=>n.y))+150;
  for(const n of g.nodes.filter(n=>studioScopeKinds.has(n.kind))) {
    place(n,anchors.get(n.id)??0,({world:-450,campaign:-300,chapter:-150})[n.kind],-150);
  }
  for(const n of g.nodes.filter(n=>!studioScopeKinds.has(n.kind)&&!studioStoryKinds.has(n.kind))){
    let owner=nodes.get(n.parent);
    while(!studioScopeKinds.has(owner.kind)&&!studioStoryKinds.has(owner.kind))owner=nodes.get(owner.parent);
    place(n,owner.x,bottom);
  }
  return g;
}
function studioSnapshot(graph) {
  const compact=copy(graph);
  for(const n of compact.nodes)if(!n.pinned)n.x=n.y=0;
  return JSON.stringify(compact);
}
function studioGraph() {
  if (!d.studio) return null;
  if (studioOwner !== d) {
    const state = d.studio;
    studioArrange(validateStoryGraph(state.graph));
    studioOwner=d;
    studioLast=copy(state);
    studioUndo.length=studioRedo.length=0;
    studioReset();
  }
  return d.studio.graph;
}
function studioChanged() {
  try {
    studioArrange(validateStoryGraph(d.studio.graph));
  } catch(error) {
    d.studio=copy(studioLast);
    studioReset();
    render();
    toast(error.message);
    return false;
  }
  studioUndo.push(studioLast);
  if(studioUndo.length>60)studioUndo.shift();
  studioRedo.length=0;
  studioLast=copy(d.studio);
  persist();
  return true;
}
function studioRestore(from,to) {
  if(!from.length)return toast("No more changes in this session.");
  to.push(studioLast);
  studioLast=from.pop();
  d.studio=copy(studioLast);
  studioReset();
  persist();
  render();
}
function studioReplace(graph,baseline) {
  validateStoryGraph(graph);
  if(baseline)validateStoryGraph(baseline);
  if (baseline && baseline.id !== graph.id) throw Error("The source and draft must be the same story.");
  if (studioGraph()) checkpoint("Before switching");
  db.draft = d = {studio: {graph: copy(graph), baseline: copy(baseline)}};
  page = "author";
  studioGraph();
  snapshot(graph.title);
  closeModal();
  render();
}

function newStoryForm() {
  return `<form id="newStory" class="col">
    <label>Story title<input name="name" maxlength="120" required autocomplete="off"></label>
    <label><span>What sets the story in motion? <small>(optional)</small></span><textarea name="premise" rows="4"></textarea></label>
    <button class="fill" type="submit">${ico("plus")}Create story</button></form>`;
}

function studioCreate() {
  modal("New story", `<p>Your current story stays in Revisions. You'll start with one campaign, an opening chapter and a first event.</p>${newStoryForm()}`);
  $("#newStory input").focus();
}

function createFromForm(e) {
    e.preventDefault();
    const f=new FormData(e.target);
    const title=f.get("name").trim(),text=f.get("premise").trim();
    if (!title) {
      const input = e.target.elements.name;
      input.setCustomValidity("Enter a story title.");
      input.oninput = () => input.setCustomValidity("");
      input.reportValidity();
      return;
    }
    const node=(kind,name,parent,words="")=>({id:kind,kind,title:name,text:words,parent,status:"idea",asset:"",passage:"",importance:3,pinned:false,x:0,y:0});
    const first=node("event","First event","chapter",text);
    studioReplace({format:"story-graph/1",id:uid(),title,nodes:[
      node("world",title,""),node("campaign","Main campaign","world"),node("chapter","Opening","campaign"),first
    ],edges:[]},null);

}

function studioSource() {
  const graph = unityStory.graph;
  const baseline = d.studio?.baseline;
  const stale = graph && baseline && studioSnapshot(baseline) !== studioSnapshot(graph);
  modal("Unity source", `<p>In Unity, choose <b>Tools → Game → Story Atlas</b>. Save your plan in <b>Assets/_Game/Stories</b> and open its JSON file here.</p>
    ${graph ? `<h3>${esc(graph.title)}</h3><p>Loaded from Unity · ${graph.nodes.length} nodes · ${studioCatalog().length} indexed records</p>` : "<p>No Unity story is connected. You can still work with a saved file.</p>"}
    ${stale ? '<p class="note warn">The loaded Unity story differs from your starting version. Save a revision before switching.</p>' : ""}
    <p>To apply your draft, choose <b>Export proposal</b>. In Story Atlas, open the matching plan and select <b>Review Proposal</b>. A new story can be reviewed directly. Save in Unity when you approve the result.</p>
    <div class="actions">${graph ? btn("studio:refresh","Use Unity version","history") : ""}${btn("studio:open","Open story","up")}${d.studio ? btn("studio:export","Export proposal","save","fill") : ""}</div>`);
}
function studioOpen() {
  const pick=document.createElement("input");
  pick.type="file";
  pick.accept=".json";
  pick.onchange=async()=>{
    try {
      const input=JSON.parse(await pick.files[0].text());
      if (input?.format === "story-proposal/1") {
        if (!Object.hasOwn(input,"baseline")) throw Error("The proposal is missing its Unity source.");
        studioReplace(input.graph,input.baseline);
      } else {
        studioReplace(input,input);
      }
    } catch(error){modal("Cannot open story",`<p>${esc(error.message)}</p><p>Choose a saved story graph or a web proposal.</p>`);}
  };
  pick.click();
}
const studioReading=[];
function studioRead(id,reset=false) {
  const graph=studioGraph();
  const all=graph.nodes.filter(n=>studioStoryKinds.has(n.kind));
  if(reset)studioReading.length=0;
  const first=all.find(n=>!graph.edges.some(e=>e.kind==="flow"&&e.to===n.id)) || all[0];
  const node=all.find(n=>n.id===id) || first;
  if(!node)return toast("Add an event first.");
  studioReading.push(node.id);
  const links=graph.edges.filter(e=>e.kind==="flow"&&e.from===node.id);
  const children=graph.nodes.filter(n=>n.parent===node.id);
  modal(node.title,`<div class="upper">${esc(studioLabel(node.parent))} · Read through</div>
    <p class="storyline wrap">${esc(node.text || node.title)}</p>
    ${children.map(n=>`<p class="soft wrap"><b>${esc(n.title)}</b><br>${esc(n.text)}</p>`).join("")}
    <div class="stack">${links.map(e=>btn("studio:visit:"+e.to,e.label?e.label+" · "+studioLabel(e.to):studioLabel(e.to),"right")).join("")||"<p>End of this path.</p>"}</div>
    <div class="actions">${studioReading.length>1?btn("studio:back","Back","history","link"):""}
    ${btn("studio:visitStart","Start over","play","link")}${btn("studio:focus:"+node.id,"Show on map","atlas","link")}</div>`);
}
function dispatchStudio(action) {
  const g=studioGraph();
  switch(action){
    case "studio:new":return studioCreate();
    case "studio:source":return studioSource();
    case "studio:open":return studioOpen();
    case "studio:refresh":
      if(!g || confirm("Switch to the loaded Unity version? Your current draft will be kept as a revision."))studioReplace(unityStory.graph,unityStory.graph);
      return;
    case "studio:undo":return studioRestore(studioUndo,studioRedo);
    case "studio:redo":return studioRestore(studioRedo,studioUndo);
    case "studio:export": {
      const graph=copy(g);
      const baseline=d.studio.baseline;
      const originals=new Map((baseline?.nodes || []).map(node=>[node.id,node]));
      for(const n of graph.nodes){
        if(n.pinned)continue;
        const original=originals.get(n.id);
        n.x=original?.x??0;
        n.y=original?.y??0;
      }
      return saveFile("Story-Atlas-proposal.json",{format:"story-proposal/1",baseline,graph});
    }
    case "studio:read":return studioRead(studioUi.selected,true);
    case "studio:visitStart":return studioRead("",true);
    case "studio:back":
      studioReading.pop();
      return studioRead(studioReading.pop());
    default:
      if(action.startsWith("studio:visit:"))return studioRead(action.slice("studio:visit:".length));
      return studioAction(action);
  }
}
