(() => {
  "use strict";

  const app = document.getElementById("app");
  const state = {
    data: null,
    mode: "single",
    views:{single:"manual",double:"manual",control:"manual"}, query:"", actualOnly:false,
    buildQuery:"", bucket:"ALL", sortKey:"bucket", sortDir:1, compare:new Map(),
    inspectorWidth:365, selected:null, dock:null, divider:null, historyOpen:false, dark:false,
    zooms:{building:1,single:1,double:1,control:1},
    focus: null,
    animation: null,
    nodes: new Map(),
    shell: null,
    svg: null,
    layoutButton: null,
  };

  const $ = (parent, tag, cls = "", text = null) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== null && text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  };

  const svgEl = (tag, attrs = {}) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    return el;
  };

  const getLib = (mode = state.mode) => {
    if (mode === "single") return state.data.singleCore;
    if (mode === "double") return state.data.doubleCore;
    return state.data.controlCore;
  };

  const modeLabel = (mode = state.mode) =>
    mode === "single" ? "Urea Single-Core" :
    mode === "double" ? "Urea Double-Core" : "Urea-Linker Control";

  const cardId = (card) => card.uid || card.id;
  const clampZoom = (z) => Math.max(0.04, Math.min(2, Math.round(z * 100) / 100));

  function stopAnimation() {
    if (state.animation) cancelAnimationFrame(state.animation);
    state.animation = null;
  }

  function legendItem(parent, label, stateName) {
    const wrap = $(parent, "span", "uil-legend-item");
    $(wrap, "span", `uil-dot ${stateName}`);
    $(wrap, "span", "", label);
  }

  function renderTop(root) {
    const top = $(root,"div","uil-topbar");
    const brand = $(top,"div","uil-title-wrap");
    $(brand,"div","uil-brand-mark","IL").setAttribute("aria-hidden","true");
    const titles = $(brand,"div","uil-brand-titles");
    $(titles,"div","uil-kicker","ART RESEARCH");
    $(titles,"h2","uil-title","Urea IL Library");
    const tabs = $(top,"nav","uil-tabs"); tabs.setAttribute("aria-label","Library navigation");
    [["building","Building Blocks"],["single","Single-Core"],["double","Double-Core"],["control","Linker Control"]].forEach(([key,label])=>{
      const b=$(tabs,"button","uil-tab"+(state.mode===key?" active":""),label);
      b.setAttribute("aria-current",state.mode===key?"page":"false");
      b.onclick=()=>{state.mode=key;state.focus=null;render()};
    });
    const actions=$(top,"div","uil-top-actions");
    const legend=$(actions,"div","uil-legend");
    [["Untested","untested"],["PASS","pass"],["FAIL","fail"],["HIT","hit"]].forEach(([label,key])=>legendItem(legend,label,key));
    $(legend,"span","uil-route-legend","→ actual synthesis");
    $(actions,"span","uil-public-badge","READ ONLY");
    const theme=$(actions,"button","uil-web-theme",state.dark?"Light":"Dark");
    theme.onclick=()=>{state.dark=!state.dark;document.documentElement.classList.toggle("theme-dark",state.dark);theme.textContent=state.dark?"Light":"Dark"};
    if(state.mode!=="building"){
      const h=$(root,"details","uil-history");
      h.open=state.historyOpen;h.ontoggle=()=>{state.historyOpen=h.open};
      $(h,"summary","uil-history-summary","Project route history");
      const route=$(h,"div","uil-project-route");
      (state.data.project?.routeHistory||[]).forEach((step,i)=>{
        if(i)$(route,"span","uil-project-route-arrow","→");
        const s=$(route,"span","uil-project-route-step "+(step.state||""));
        $(s,"strong","",step.label);if(step.detail)$(s,"span","uil-project-route-detail",step.detail);
      });
    }
  }
  const displayId=c=>c.displayId||c.targetId||c.id||"—";
  const val=v=>v===undefined||v===null||v===""?"—":String(v);
  const statusOf=c=>["untested","pass","fail","hit"].includes(c.screening)?c.screening:"untested";
  const buildingFields=[["bucket","Bucket"],["chemical","Chemical"],["role","Role"],["formula","Formula"],["mw","MW"],["supplier","Supplier / Catalog"],["tier","Tier"],["smiles","SMILES"]];
  const noteFields=[["physicalState","Physical state / 물성"],["reactionObservation","Reaction observation / 반응 특이사항"],["analysis","Analysis / 분석 결과"],["byproducts","Byproducts / 부산물"],["purification","Purification / 정제"],["memo","Free memo / 메모"]];
  function drawStructure(parent,source){
    // SVG is displayed in image context; it cannot execute embedded scripts.
    if(!source){$(parent,"span","uil-no-structure","No structure");return}
    const img=$(parent,"img","uil-molecule-img");img.alt="Molecular structure";img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(source);
  }
  function button(parent,label,fn,cls="uil-view-btn"){
    const b=$(parent,"button",cls,label);b.type="button";b.onclick=fn;return b;
  }
  function choice(parent,label,items,current,fn){
    const sel=$(parent,"select","uil-select");sel.setAttribute("aria-label",label);
    items.forEach(([k,v])=>{const o=$(sel,"option","",v);o.value=k});sel.value=current;sel.onchange=()=>fn(sel.value);return sel;
  }
  function heading(body,title,sub){
    const h=$(body,"div","uil-library-heading");$(h,"h2","",title);$(h,"span","",sub);
  }
  function render(){
    stopAnimation();app.replaceChildren();state.selected=null;state.nodes=new Map();
    const isMap=state.mode!=="building"&&state.views[state.mode]==="manual";
    const root=$(app,"main","uil-root"+(isMap?" uil-manual-active":""));
    renderTop(root);
    const workspace=$(root,"div","uil-workspace");
    workspace.style.setProperty("--uil-inspector-width",state.inspectorWidth+"px");
    const body=$(workspace,"div","uil-body");
    const divider=$(workspace,"div","uil-inspector-divider");divider.hidden=true;divider.tabIndex=0;
    divider.setAttribute("role","separator");divider.setAttribute("aria-label","Resize detail panel");divider.setAttribute("aria-orientation","vertical");
    const resize=w=>{state.inspectorWidth=Math.max(300,Math.min(560,workspace.clientWidth-300,w));workspace.style.setProperty("--uil-inspector-width",state.inspectorWidth+"px");divider.setAttribute("aria-valuenow",state.inspectorWidth)};
    divider.onkeydown=e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();resize(state.inspectorWidth+(e.key==="ArrowLeft"?24:-24))}};
    divider.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();divider.setPointerCapture(e.pointerId);const x=e.clientX,w=state.inspectorWidth;divider.onpointermove=ev=>resize(w+x-ev.clientX);divider.onpointerup=divider.onpointercancel=()=>{divider.onpointermove=null}};
    state.dock=$(workspace,"aside","uil-inspector");state.dock.hidden=true;state.dock.setAttribute("aria-label","Read-only detail inspector");state.divider=divider;
    if(state.mode==="building")renderBuilding(body);
    else renderLibrary(body);
  }
  function compareKey(kind,item){return kind==="building"?"b:"+state.data.buildingBlocks.indexOf(item):"l:"+cardId(item)}
  function compareToggle(kind,item,checked){
    const k=compareKey(kind,item);
    if(checked){if(state.compare.size>=4)return false;state.compare.set(k,{kind,item})}else state.compare.delete(k);
    return true;
  }
  function compareBar(parent){
    const bar=$(parent,"div","uil-compare-bar");
    const count=$(bar,"span","",state.compare.size+" selected");
    const show=button(bar,"Compare",()=>openCompare());
    const clear=button(bar,"Clear",()=>{state.compare.clear();render()});
    count.setAttribute("role","status");
    const sync=()=>{count.textContent=state.compare.size+" selected";show.disabled=state.compare.size<2;clear.disabled=!state.compare.size;document.querySelectorAll("[data-compare-key]").forEach(cb=>cb.checked=state.compare.has(cb.dataset.compareKey))};
    state.updateCompare=sync;sync();return bar;
  }
  function comparisonCheck(parent,kind,item){
    const label=$(parent,"label","uil-check uil-compare-check");
    const cb=$(label,"input");cb.type="checkbox";cb.checked=state.compare.has(compareKey(kind,item));cb.setAttribute("aria-label","Compare "+(item.chemical||displayId(item)));
    cb.dataset.compareKey=compareKey(kind,item);cb.onclick=e=>e.stopPropagation();
    cb.onchange=()=>{if(!compareToggle(kind,item,cb.checked)){cb.checked=false;state.updateCompare?.();return}state.updateCompare?.()};
    return cb;
  }
  function openCompare(){
    if(state.compare.size<2)return;
    const dialog=$(document.body,"dialog","uil-compare-dialog");
    const header=$(dialog,"div","uil-compare-heading");$(header,"h2","","Compare selected structures");button(header,"Close",()=>dialog.close());
    const selected=[...state.compare.values()];
    const wrap=$(dialog,"div","uil-compare-scroll");
    const table=$(wrap,"table","uil-compare-table");const tr=$(table,"tr");$(tr,"th","","Property");
    selected.forEach(({item})=>{const th=$(tr,"th");$(th,"div","",item.chemical||displayId(item));drawStructure($(th,"div","uil-compare-structure"),item.svg)});
    const props=[["bucket","Bucket"],["core","Core"],["tailCode","Tail"],["role","Role"],["reaction","Reaction"],["formula","Formula"],["mw","MW"],["screening","Screening"],["actualSynthesis","Actual synthesis"],["supplier","Supplier / Catalog"],["tier","Tier"],["smiles","SMILES"]];
    props.forEach(([key,label])=>{if(!selected.some(({item})=>item[key]!==undefined))return;const row=$(table,"tr");$(row,"th","",label);selected.forEach(({item})=>$(row,"td",key==="smiles"?"uil-mono":"",typeof item[key]==="boolean"?(item[key]?"Yes":"No"):val(item[key])))});
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();
  }
  function addZoom(toolbar,target,viewport,key){
    const group=$(toolbar,"div","uil-zoom-group");
    const apply=z=>{state.zooms[key]=Math.max(.25,Math.min(1.75,Math.round(z*100)/100));target().style.zoom=state.zooms[key];label.textContent=Math.round(state.zooms[key]*100)+"%"};
    const minus=button(group,"−",()=>apply(state.zooms[key]-.1),"uil-zoom-btn");
    const label=button(group,"100%",()=>apply(1),"uil-zoom-label");
    const plus=button(group,"+",()=>apply(state.zooms[key]+.1),"uil-zoom-btn");
    const fit=button(group,"Fit",()=>{target().style.zoom="1";apply(Math.min(1,viewport().clientWidth/Math.max(1,target().scrollWidth)))},"uil-zoom-fit");
    minus.setAttribute("aria-label","Zoom out");plus.setAttribute("aria-label","Zoom in");label.setAttribute("aria-label","Reset zoom");fit.setAttribute("aria-label","Fit view");
    viewport().addEventListener("wheel",e=>{if(!e.ctrlKey)return;e.preventDefault();apply(state.zooms[key]+(e.deltaY<0?.1:-.1))},{passive:false});apply(state.zooms[key]);
  }
  function renderBuilding(body){
    const blocks=state.data.buildingBlocks||[];
    heading(body,"Building Blocks",blocks.length+" registered materials");
    const toolbar=$(body,"div","uil-toolbar");
    const search=$(toolbar,"input","uil-search");search.type="search";search.placeholder="Chemical / role / SMILES / supplier";search.setAttribute("aria-label","Search building blocks");search.value=state.buildQuery;
    const bucket=choice(toolbar,"Building block category",[["ALL","All categories"],...Array.from(new Set(blocks.map(b=>b.bucket))).filter(Boolean).map(b=>[b,b])],state.bucket,v=>{state.bucket=v;draw()});
    const count=$(toolbar,"span","uil-count");count.setAttribute("role","status");
    compareBar(toolbar);
    const wrap=$(body,"div","uil-table-wrap"),table=$(wrap,"table","uil-table");
    const thead=$(table,"thead"),hr=$(thead,"tr"),tbody=$(table,"tbody");
    $(hr,"th","","Compare");$(hr,"th","","Structure");
    buildingFields.forEach(([key,label])=>{const th=$(hr,"th");th.dataset.key=key;button(th,label,()=>{if(state.sortKey===key)state.sortDir*=-1;else{state.sortKey=key;state.sortDir=1}draw()},"uil-sort-header")});
    addZoom(toolbar,()=>table,()=>wrap,"building");
    const draw=()=>{
      tbody.replaceChildren();
      const q=state.buildQuery.trim().toLowerCase();
      const rows=blocks.filter(b=>(state.bucket==="ALL"||b.bucket===state.bucket)&&(!q||buildingFields.some(([k])=>String(b[k]??"").toLowerCase().includes(q))));
      rows.sort((a,b)=>state.sortDir*(typeof a[state.sortKey]==="number"&&typeof b[state.sortKey]==="number"?a[state.sortKey]-b[state.sortKey]:String(a[state.sortKey]??"").localeCompare(String(b[state.sortKey]??""),undefined,{numeric:true})));
      hr.querySelectorAll("[data-key]").forEach(th=>th.setAttribute("aria-sort",th.dataset.key===state.sortKey?(state.sortDir===1?"ascending":"descending"):"none"));
      count.textContent=rows.length+" of "+blocks.length+" building blocks";
      if(!rows.length){const td=$( $(tbody,"tr"),"td","uil-empty-state","No matching building blocks.");td.colSpan=10}
      rows.forEach(b=>{
        const row=$(tbody,"tr");comparisonCheck($(row,"td"),"building",b);
        drawStructure($(row,"td","uil-mini-structure"),b.svg);
        buildingFields.forEach(([key])=>{const td=$(row,"td",key==="smiles"?"uil-mono":"");if(key==="chemical")button(td,val(b[key]),()=>openDetails(b,null,"building"),"uil-text-action");else td.textContent=val(b[key])});
      });
    };
    search.oninput=()=>{state.buildQuery=search.value;draw()};
    draw();
  }
  function renderLibrary(body){
    const lib=getLib(),cards=lib.cards||[],view=state.views[state.mode];
    heading(body,modeLabel(),cards.length+" candidate lipids");
    const toolbar=$(body,"div","uil-toolbar");
    choice(toolbar,"View mode",[["manual","Manual"],["matrix","Core × Tail"],["reaction","Reaction"],["carbon","Tail C"],["screening","Screening"]],view,v=>{state.views[state.mode]=v;render()});
    const search=$(toolbar,"input","uil-search");search.type="search";search.placeholder="Search lipid / core / tail";search.setAttribute("aria-label","Search lipids");search.value=state.query;
    const label=$(toolbar,"label","uil-check");const actual=$(label,"input");actual.type="checkbox";actual.checked=state.actualOnly;$(label,"span","","Synthesized only");
    const count=$(toolbar,"span","uil-count");count.setAttribute("role","status");
    compareBar(toolbar);
    const host=$(body,"div","uil-library-host "+(view==="manual"?"uil-manual-host":"uil-standard-host"));
    const draw=()=>{
      stopAnimation();closeDetails();host.replaceChildren();
      const q=state.query.trim().toLowerCase();
      const filtered=cards.filter(c=>(!state.actualOnly||c.actualSynthesis)&&(!q||[displayId(c),c.core,c.tailCode,c.reaction,c.smiles].some(v=>String(v??"").toLowerCase().includes(q))));
      count.textContent=filtered.length+" of "+cards.length+" lipids";
      if(!filtered.length){$(host,"div","uil-empty-state","No matching lipids.");return}
      if(view==="manual")renderManual(host,filtered);
      else if(view==="matrix")renderMatrix(host,filtered);
      else renderGrouped(host,filtered,view);
    };
    if(view!=="manual")addZoom(toolbar,()=>host,()=>body,state.mode);
    let timer;search.oninput=()=>{state.query=search.value;clearTimeout(timer);timer=setTimeout(()=>{if(host.isConnected)draw()},150)};
    actual.onchange=()=>{state.actualOnly=actual.checked;draw()};
    draw();
  }
  function renderMatrix(root,cards){
    const tails=state.data.tails||[],cores=getLib().cores||[];
    const scroll=$(root,"div","uil-matrix-scroll"),grid=$(scroll,"div","uil-matrix");
    grid.style.gridTemplateColumns="190px repeat("+tails.length+", 220px)";
    $(grid,"div","uil-corner",modeLabel());
    tails.forEach(t=>{const h=$(grid,"div","uil-tail-head");$(h,"div","uil-tail-code",t.code);$(h,"div","uil-tail-name",t.name);$(h,"div","uil-tail-meta",t.reaction+" · C"+t.carbon)});
    cores.forEach(core=>{
      const h=$(grid,"div","uil-core-head");$(h,"div","uil-core-code",core.code||"U1");$(h,"div","uil-core-name",core.name||"");if(core.arm)$(h,"div","uil-core-meta",core.arm);
      tails.forEach(t=>{
        const cell=$(grid,"div","uil-matrix-cell"),matches=cards.filter(c=>c.core===(core.code||"U1")&&c.tailCode===t.code);
        if(!matches.length)$(cell,"div","uil-empty-cell","—");
        else matches.forEach(c=>{const wrap=$(cell,"div","uil-route-wrap"+(c.actualSynthesis?" active":""));$(wrap,"div","uil-route-arrow","→");renderCard(wrap,c)});
      });
    });
  }
  function renderGrouped(root,cards,view){
    const group=new Map();
    const ordered=[...cards].sort((a,b)=>view==="carbon"?(a.tailCarbon||0)-(b.tailCarbon||0):String(a.core).localeCompare(String(b.core))||(a.tailCarbon||0)-(b.tailCarbon||0));
    ordered.forEach(c=>{const k=view==="reaction"?val(c.reaction):view==="carbon"?"C"+val(c.tailCarbon):statusOf(c).toUpperCase();if(!group.has(k))group.set(k,[]);group.get(k).push(c)});
    group.forEach((list,key)=>{const section=$(root,"section","uil-group");$(section,"h3","uil-group-title",key+" · "+list.length);const grid=$(section,"div","uil-card-grid");list.forEach(c=>renderCard($(grid,"div","uil-free-wrap"),c))});
  }
  function closeDetails(){
    if(state.selected){state.selected.classList.remove("flipped");state.selected.querySelector(".uil-front")?.setAttribute("aria-expanded","false")}
    state.selected=null;
    if(state.dock){state.dock.replaceChildren();state.dock.hidden=true}if(state.divider)state.divider.hidden=true;
  }
  function openDetails(item,shell,kind="lipid"){
    if(shell&&state.selected===shell){closeDetails();return}
    closeDetails();state.selected=shell;
    if(shell){shell.classList.add("flipped");shell.querySelector(".uil-front").setAttribute("aria-expanded","true")}
    const dock=state.dock;dock.hidden=false;state.divider.hidden=false;
    const back=$(dock,"div","uil-card-face uil-back");
    const head=$(back,"div","uil-back-head"),title=$(head,"div","uil-detail-title");
    $(title,"span","uil-detail-kicker",kind==="building"?"BUILDING BLOCK · READ ONLY":"LIPID DETAILS · READ ONLY");
    $(title,"strong","",item.chemical||displayId(item));
    button(head,"×",()=>{closeDetails();shell?.querySelector(".uil-front")?.focus()},"uil-back-btn").setAttribute("aria-label","Close details");
    const nav=$(back,"nav","uil-detail-nav"),body=$(back,"div","uil-back-body");
    const meta=$(body,"div","uil-back-meta");drawStructure($(meta,"div","uil-detail-structure"),item.svg);
    const facts=$(meta,"div","uil-detail-facts");
    const fields=kind==="building"?buildingFields.filter(([k])=>k!=="smiles"&&k!=="chemical"):[["targetId","Identity"],["core","Core"],["tailCode","Tail"],["reaction","Reaction"],["mw","MW"]];
    fields.forEach(([k,label])=>{const row=$(facts,"div","uil-detail-fact");$(row,"span","",label);$(row,"strong","",val(item[k]||(k==="targetId"?displayId(item):null)))});
    if(kind==="lipid"){
      const samples=(item.sampleHistory||[]).map(x=>x.sampleId).filter(Boolean);
      if(samples.length){const row=$(facts,"div","uil-detail-fact");$(row,"span","","Samples");$(row,"strong","",samples.join(", "))}
      $(body,"h3","uil-detail-section","Screening & synthesis").id="section-status";
      readOnlyField(body,"Screening",statusOf(item).toUpperCase());readOnlyField(body,"Actual synthesis",item.actualSynthesis?"Yes":"No");
      $(body,"h3","uil-detail-section","Experiment record").id="section-notes";
      noteFields.forEach(([key,label])=>readOnlyNote(body,label,item.notes?.[key]||"—"));
    }
    $(body,"h3","uil-detail-section","Structure").id="section-smiles";readOnlyNote(body,"SMILES",val(item.smiles),true);
    const links=[["Overview",".uil-back-meta"],...(kind==="lipid"?[["Screening","#section-status"],["Notes","#section-notes"]]:[]),["SMILES","#section-smiles"]];
    links.forEach(([label,selector])=>button(nav,label,()=>{const t=body.querySelector(selector);body.scrollTop+=t.getBoundingClientRect().top-body.getBoundingClientRect().top-10}));
    const cmp=$(body,"div","uil-detail-section");comparisonCheck(cmp,kind,item);$(cmp,"span",""," Add to comparison (up to 4)");
    back.addEventListener("wheel",e=>e.stopPropagation(),{passive:true});
    back.addEventListener("keydown",e=>{if(e.key==="Escape"){closeDetails();shell?.querySelector(".uil-front")?.focus()}});
  }
  function renderCard(parent,card){
    const shell=$(parent,"div","uil-card status-"+statusOf(card));
    const inner=$(shell,"div","uil-flip-inner"),front=$(inner,"div","uil-card-face uil-front");
    front.tabIndex=0;front.setAttribute("role","button");front.setAttribute("aria-label","Open "+displayId(card));front.setAttribute("aria-expanded","false");
    const h=$(front,"div","uil-card-id");$(h,"span","uil-id-text",displayId(card));$(h,"span","uil-card-open","↗");
    drawStructure($(front,"div","uil-structure"),card.svg);
    $(front,"div","uil-card-spec",[card.core,card.tailCode,card.mw?"MW "+card.mw:""].filter(Boolean).join(" / "));
    const foot=$(front,"div","uil-card-footer");$(foot,"span","uil-status-chip",statusOf(card).toUpperCase());if(card.actualSynthesis)$(foot,"span","uil-actual-chip","SYNTH");
    front.onclick=e=>{if(front.dataset.justDragged==="1"){front.dataset.justDragged="0";return}e.stopPropagation();openDetails(card,shell)};
    front.onkeydown=e=>{if(e.target===front&&["Enter"," "].includes(e.key)){e.preventDefault();openDetails(card,shell)}};
    return front;
  }
  function readOnlyField(parent,label,value){
    const row=$(parent,"div","uil-detail-fact");$(row,"span","",label);$(row,"strong","",value);
  }
  function readOnlyNote(parent,label,value,mono=false){
    const box=$(parent,"div","uil-note-field");$(box,"label","",label);$(box,"div","uil-readonly-value"+(mono?" uil-mono":""),value||"—");
  }


  function ensureMindmap(lib) {
    if (!lib.mindmap) lib.mindmap = {};
    const mm = lib.mindmap;
    if (!mm.positions) mm.positions = {};
    if (!Array.isArray(mm.edges)) mm.edges = [];
    if (typeof mm.showRelationEdges !== "boolean") mm.showRelationEdges = true;
    if (!mm._viewerInitialized) { mm.layoutFrozen = true; mm._viewerInitialized = true; }
    if (typeof mm.zoom !== "number") mm.zoom = 1;
    if (typeof mm.panX !== "number") mm.panX = 24;
    if (typeof mm.panY !== "number") mm.panY = 24;
    return mm;
  }

  function renderManual(root, cards) {
    const lib = getLib();
    const mm = ensureMindmap(lib);
    const toolbar = $(root, "div", "uil-toolbar uil-mindmap-toolbar");
    const cameraGroup = $(toolbar, "div", "uil-tool-group uil-tool-camera");
    const zoomGroup = $(cameraGroup, "div", "uil-zoom-group");
    const zoomOut = $(zoomGroup, "button", "uil-zoom-btn", "−");
    const zoomLabel = $(zoomGroup, "button", "uil-zoom-label", `${Math.round(mm.zoom * 100)}%`);
    const zoomIn = $(zoomGroup, "button", "uil-zoom-btn", "+");
    const zoomFit = $(zoomGroup, "button", "uil-zoom-fit", "Fit");
    zoomOut.setAttribute("aria-label","Zoom out");zoomIn.setAttribute("aria-label","Zoom in");zoomLabel.setAttribute("aria-label","Reset zoom");zoomFit.setAttribute("aria-label","Fit map");

    const layoutGroup = $(toolbar, "div", "uil-tool-group uil-tool-layout");
    const layoutButton = $(layoutGroup, "button",
      `uil-layout-mode ${mm.layoutFrozen ? "frozen" : "auto"}`,
      mm.layoutFrozen ? "📌 Frozen" : "◉ Auto layout");
    state.layoutButton = layoutButton;

    const relationLabel = $(layoutGroup, "label", "uil-check");
    const relationToggle = $(relationLabel, "input");
    relationToggle.type = "checkbox";
    relationToggle.checked = mm.showRelationEdges !== false;
    $(relationLabel, "span", "", "Links");

    const actionGroup = $(toolbar, "div", "uil-tool-group uil-tool-actions");
    const resetBtn = $(actionGroup, "button", "uil-view-btn", "Reset");
    resetBtn.title = "Reset this browser session layout";
    const printBtn = $(actionGroup, "button", "uil-view-btn uil-vector-pdf-btn", "PDF · A3");
    printBtn.title = "현재 Manual map만 A3 landscape 한 장에 맞춰 벡터 PDF로 인쇄합니다.";
    $(toolbar, "span", "uil-public-note", "Session-only layout · drag · zoom · highlight");

    const shell = $(root, "div", "uil-mindmap-shell");
    const world = $(shell, "div", "uil-mindmap-world");
    const stage = $(world, "div", "uil-mindmap-stage");
    state.shell = shell;
    const stageWidth = 100000;
    const stageHeight = 100000;
    world.style.width = `${stageWidth}px`;
    world.style.height = `${stageHeight}px`;
    stage.style.width = `${stageWidth}px`;
    stage.style.height = `${stageHeight}px`;

    const applyCamera = () => {
      world.style.transform = `translate(${mm.panX}px,${mm.panY}px) scale(${clampZoom(mm.zoom)})`;
      zoomLabel.textContent = `${Math.round(mm.zoom * 100)}%`;
    };
    const applyZoom = (nextZoom, anchorX = null, anchorY = null) => {
      const oldZoom = clampZoom(mm.zoom);
      const next = clampZoom(nextZoom);
      if (anchorX !== null && anchorY !== null) {
        const lx = (anchorX - mm.panX) / oldZoom;
        const ly = (anchorY - mm.panY) / oldZoom;
        mm.panX = anchorX - lx * next;
        mm.panY = anchorY - ly * next;
      }
      mm.zoom = next;
      applyCamera();
    };
    applyCamera();

    const svg = svgEl("svg", {
      class: "uil-mindmap-svg",
      width: stageWidth,
      height: stageHeight,
      viewBox: `0 0 ${stageWidth} ${stageHeight}`,
    });
    stage.appendChild(svg);
    state.svg = svg;

    const defs = svgEl("defs");
    defs.innerHTML = '<marker id="uil-arrow-relation" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#98a2b3"/></marker>' +
      '<marker id="uil-arrow-actual" markerWidth="9" markerHeight="9" refX="8" refY="3.5" orient="auto"><path d="M0,0 L0,7 L8,3.5 z" fill="#2563eb"/></marker>' +
      '<marker id="uil-arrow-manual" markerWidth="9" markerHeight="9" refX="8" refY="3.5" orient="auto"><path d="M0,0 L0,7 L8,3.5 z" fill="#7c3aed"/></marker>';
    svg.appendChild(defs);

    const nodes = new Map();
    state.nodes = nodes;
    const positions = mm.positions;
    const cores = lib.cores || [];
    const tails = state.data.tails || [];
    const inters = state.data.intermediates || [];

    const ensurePos = (id, kind, idx, card = null) => {
      if (positions[id]) return positions[id];
      let x = 80, y = 80;
      if (kind === "tail") {
        x = 520 + idx * 280;
        y = 70;
      } else if (kind === "core") {
        x = 70;
        y = 340 + idx * (state.mode === "single" ? 880 : 860);
      } else if (card) {
        const ci = Math.max(0, cores.findIndex(c => c.code === card.core));
        const ti = Math.max(0, tails.findIndex(t => t.code === card.tailCode));
        x = 430 + (ti % 3) * 250;
        y = 260 + ci * (state.mode === "single" ? 880 : 860) + Math.floor(ti / 3) * 270;
      }
      positions[id] = { x, y };
      return positions[id];
    };

    const addNode = (id, kind, pos, el, w, h) => {
      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
      el.dataset.nodeId = id;
      nodes.set(id, { id, kind, pos, el, w, h });
    };

    cores.forEach((core, idx) => {
      const iid = core.intermediateId || core.code;
      const id = `core:${iid}`;
      const pos = ensurePos(id, "core", idx);
      const src = inters.find(x => x.intermediateId === iid);
      const el = $(stage, "div", "uil-map-source uil-map-core");
      $(el, "div", "uil-map-source-code", iid);
      $(el, "div", "uil-map-source-name", core.name || src?.name || core.code);
      if (src?.svg) {
        const structure = $(el, "div", "uil-map-source-structure");
        drawStructure(structure,src.svg);
      }
      addNode(id, "core", pos, el, 190, src?.svg ? 150 : 90);
      bindNodeDrag(el, id, mm, nodes, svg, lib, false);
      bindSourceFocus(el, id, lib, nodes, svg);
    });

    tails.forEach((tail, idx) => {
      const id = `tail:${tail.code}`;
      const pos = ensurePos(id, "tail", idx);
      const el = $(stage, "div", "uil-map-source uil-map-tail");
      $(el, "div", "uil-map-source-code", tail.code);
      $(el, "div", "uil-map-source-name", tail.name);
      $(el, "div", "uil-map-source-meta", `${tail.reaction} · C${tail.carbon}`);
      if (tail.svg) {
        const structure = $(el, "div", "uil-map-source-structure");
        drawStructure(structure,tail.svg);
      }
      addNode(id, "tail", pos, el, 190, tail.svg ? 160 : 84);
      bindNodeDrag(el, id, mm, nodes, svg, lib, false);
      bindSourceFocus(el, id, lib, nodes, svg);
    });

    cards.forEach((card, idx) => {
      const id = cardId(card);
      const pos = ensurePos(id, "card", idx, card);
      const node = $(stage, "div", "uil-map-card-node");
      const dragHandle = renderCard(node, card);
      addNode(id, "card", pos, node, 184, 228);
      if (dragHandle) bindNodeDrag(dragHandle, id, mm, nodes, svg, lib, true, node);
    });

    drawEdges(svg, cards, lib, nodes);

    zoomOut.onclick = () => applyZoom(mm.zoom - 0.1);
    zoomIn.onclick = () => applyZoom(mm.zoom + 0.1);
    zoomLabel.onclick = () => applyZoom(1);
    zoomFit.onclick = () => fitView(shell, nodes, mm, applyCamera);

    relationToggle.onchange = () => {
      mm.showRelationEdges = relationToggle.checked;
      drawEdges(svg, cards, lib, nodes);
    };

    layoutButton.onclick = () => {
      mm.layoutFrozen = !mm.layoutFrozen;
      updateLayoutButton(mm);
      if (mm.layoutFrozen) stopAnimation();
      else startForceLayout(nodes, cards, lib, mm, svg, stageWidth, stageHeight,
        () => fitView(shell, nodes, mm, applyCamera));
    };

    resetBtn.onclick = () => {
      stopAnimation();
      mm.positions = {};
      mm.layoutVersion = 0;
      mm.layoutFrozen = false;
      render();
    };
    printBtn.onclick = () => prepareVectorPrint(stage, nodes, mm, lib);

    shell.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest(".uil-map-card-node,.uil-map-source,button,input,label")) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      const x0 = mm.panX, y0 = mm.panY;
      shell.classList.add("panning");
      const move = (ev) => {
        mm.panX = x0 + (ev.clientX - sx);
        mm.panY = y0 + (ev.clientY - sy);
        applyCamera();
      };
      const up = () => {
        shell.classList.remove("panning");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });

    shell.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = shell.getBoundingClientRect();
      const ax = e.clientX - rect.left;
      const ay = e.clientY - rect.top;
      applyZoom(mm.zoom + (e.deltaY < 0 ? 0.1 : -0.1), ax, ay);
    }, { passive: false });

    if (!mm.layoutFrozen) {
      startForceLayout(nodes, cards, lib, mm, svg, stageWidth, stageHeight,
        () => fitView(shell, nodes, mm, applyCamera));
      requestAnimationFrame(() => fitView(shell, nodes, mm, applyCamera));
    } else {
      requestAnimationFrame(() => fitView(shell, nodes, mm, applyCamera));
    }
  }

  function updateLayoutButton(mm) {
    if (!state.layoutButton) return;
    state.layoutButton.className = `uil-layout-mode ${mm.layoutFrozen ? "frozen" : "auto"}`;
    state.layoutButton.textContent = mm.layoutFrozen ? "📌 Frozen" : "◉ Auto layout";
  }

  function bindSourceFocus(el, nodeId, lib, nodes, svg) {
    el.addEventListener("click", (e) => {
      if (el.dataset.justDragged === "1") {
        el.dataset.justDragged = "0";
        return;
      }
      e.stopPropagation();
      const active = state.focus?.mode === state.mode && state.focus?.nodeId === nodeId;
      state.focus = active ? null : { mode: state.mode, nodeId };
      drawEdges(svg, lib.cards || [], lib, nodes);
    });
  }

  function bindNodeDrag(handle, nodeId, mm, nodes, svg, lib, cardHandle = false, nodeEl = null) {
    const target = nodeEl || handle;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      handle.dataset.justDragged = "0";
      if (!mm.layoutFrozen) {
        mm.layoutFrozen = true;
        stopAnimation();
        updateLayoutButton(mm);
      }
      const pos = mm.positions[nodeId] || { x: 0, y: 0 };
      const sx = e.clientX, sy = e.clientY, x0 = pos.x, y0 = pos.y;
      let moved = false;
      const move = (ev) => {
        const z = clampZoom(mm.zoom || 1);
        const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
        if (Math.abs(dx) + Math.abs(dy) > 3 / z) moved = true;
        pos.x = Math.max(0, x0 + dx);
        pos.y = Math.max(0, y0 + dy);
        mm.positions[nodeId] = pos;
        target.style.left = `${pos.x}px`;
        target.style.top = `${pos.y}px`;
        const meta = nodes.get(nodeId);
        if (meta) meta.pos = pos;
        if (moved && meta?.kind === "card") resolveCollision(nodeId, nodes, mm, 0.22);
        drawEdges(svg, lib.cards || [], lib, nodes);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        if (moved) {
          handle.dataset.justDragged = "1";
          resolveCollision(nodeId, nodes, mm, 0.85);
          drawEdges(svg, lib.cards || [], lib, nodes);
        }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });
  }

  function resolveCollision(nodeId, nodes, mm, strength = 0.5) {
    const me = nodes.get(nodeId);
    if (!me || me.kind !== "card") return;
    const cards = [...nodes.values()].filter(n => n.kind === "card");
    const active = new Set([nodeId]);
    const rounds = strength < 0.5 ? 1 : 5;
    const maxShift = strength < 0.5 ? 5 : 14;
    const gap = 18;
    for (let round = 0; round < rounds; round++) {
      let changed = false;
      for (let i = 0; i < cards.length; i++) {
        for (let j = i + 1; j < cards.length; j++) {
          const a = cards[i], b = cards[j];
          if (!active.has(a.id) && !active.has(b.id)) continue;
          const dx = (a.pos.x + a.w / 2) - (b.pos.x + b.w / 2);
          const dy = (a.pos.y + a.h / 2) - (b.pos.y + b.h / 2);
          const ox = (a.w + b.w) / 2 + gap - Math.abs(dx);
          const oy = (a.h + b.h) / 2 + gap - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          changed = true;
          active.add(a.id); active.add(b.id);
          if (ox < oy) {
            const sign = dx === 0 ? (a.id < b.id ? -1 : 1) : Math.sign(dx);
            const push = Math.min(maxShift, Math.max(1.5, ox * 0.5 * strength));
            a.pos.x = Math.max(0, a.pos.x + sign * push);
            b.pos.x = Math.max(0, b.pos.x - sign * push);
          } else {
            const sign = dy === 0 ? (a.id < b.id ? -1 : 1) : Math.sign(dy);
            const push = Math.min(maxShift, Math.max(1.5, oy * 0.5 * strength));
            a.pos.y = Math.max(0, a.pos.y + sign * push);
            b.pos.y = Math.max(0, b.pos.y - sign * push);
          }
          [a, b].forEach(n => {
            mm.positions[n.id] = { x: n.pos.x, y: n.pos.y };
            n.el.style.left = `${n.pos.x}px`;
            n.el.style.top = `${n.pos.y}px`;
          });
        }
      }
      if (!changed) break;
    }
  }

  function drawEdges(svg, cards, lib, nodes) {
    svg.querySelectorAll(".uil-edge").forEach(x => x.remove());
    const focus = state.focus?.mode === state.mode ? state.focus : null;
    const connected = new Set();
    if (focus) {
      cards.forEach(card => {
        const cid = cardId(card);
        const core = (lib.cores || []).find(c => c.code === card.core);
        const coreId = `core:${core?.intermediateId || card.intermediateId || card.core}`;
        const tailId = `tail:${card.tailCode}`;
        if (focus.nodeId === coreId || focus.nodeId === tailId) connected.add(cid);
      });
    }

    nodes.forEach(n => {
      n.el.classList.remove("uil-focus-source", "uil-focus-match", "uil-focus-dim");
      if (!focus) return;
      if (n.id === focus.nodeId) n.el.classList.add("uil-focus-source");
      else if (n.kind === "card" && connected.has(n.id)) n.el.classList.add("uil-focus-match");
      else if (n.kind === "card") n.el.classList.add("uil-focus-dim");
    });

    const addLine = (fromId, toId, type) => {
      const a = nodes.get(fromId), b = nodes.get(toId);
      if (!a || !b) return;
      const line = svgEl("line", {
        x1: a.pos.x + a.w / 2,
        y1: a.pos.y + a.h / 2,
        x2: b.pos.x + b.w / 2,
        y2: b.pos.y + b.h / 2,
        class: `uil-edge ${type}`,
        "marker-end": `url(#uil-arrow-${type})`,
      });
      if (focus && type !== "manual") {
        const hit = connected.has(fromId) || connected.has(toId);
        line.classList.add(hit ? "focused" : "dimmed");
      }
      svg.appendChild(line);
    };

    cards.forEach(card => {
      const cid = cardId(card);
      const core = (lib.cores || []).find(c => c.code === card.core);
      const coreId = `core:${core?.intermediateId || card.intermediateId || card.core}`;
      const tailId = `tail:${card.tailCode}`;
      if (card.actualSynthesis) {
        addLine(coreId, cid, "actual");
        if (lib.mindmap.showRelationEdges !== false) addLine(tailId, cid, "relation");
      } else if (lib.mindmap.showRelationEdges !== false) {
        addLine(coreId, cid, "relation");
        addLine(tailId, cid, "relation");
      }
    });
    (lib.mindmap.edges || []).forEach(e => addLine(e.from, e.to, "manual"));
  }

  function getNodeBounds(nodes, margin = 0) {
    const list = [...nodes.values()];
    if (!list.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    list.forEach(n => {
      minX = Math.min(minX, n.pos.x);
      minY = Math.min(minY, n.pos.y);
      maxX = Math.max(maxX, n.pos.x + n.w);
      maxY = Math.max(maxY, n.pos.y + n.h);
    });
    return {
      minX: minX - margin,
      minY: minY - margin,
      maxX: maxX + margin,
      maxY: maxY + margin,
      width: Math.max(1, maxX - minX + margin * 2),
      height: Math.max(1, maxY - minY + margin * 2),
    };
  }

  function prepareVectorPrint(stage, nodes, mm, lib) {
    const bounds = getNodeBounds(nodes, 55);
    if (!bounds) return;
    document.querySelector(".uil-vector-print-root")?.remove();

    const root = $(document.body, "div", "uil-vector-print-root");
    const header = $(root, "div", "uil-vector-print-header");
    $(header, "div", "uil-vector-print-title", `ART Urea IL Visual Library · ${modeLabel()} Manual Map`);
    const stateText = mm.layoutFrozen ? "Frozen layout" : "Auto-layout snapshot";
    $(header, "div", "uil-vector-print-meta",
      `${stateText} · Structure links ${mm.showRelationEdges === false ? "OFF" : "ON"} · Blue = actual synthesis · Purple = manual link · VECTOR PDF`);

    const map = $(root, "div", "uil-vector-print-map");
    const scaler = $(map, "div", "uil-vector-print-scaler");
    const clone = stage.cloneNode(true);
    clone.classList.add("uil-vector-print-stage");
    clone.querySelectorAll(".flipped").forEach(x => x.classList.remove("flipped"));
    clone.querySelectorAll(".uil-focus-source,.uil-focus-match,.uil-focus-dim")
      .forEach(x => x.classList.remove("uil-focus-source", "uil-focus-match", "uil-focus-dim"));
    clone.style.transform = `translate(${-bounds.minX}px,${-bounds.minY}px)`;
    clone.style.transformOrigin = "0 0";

    const pageWpx = 1527, pageHpx = 1005;
    const scale = Math.min(pageWpx / bounds.width, pageHpx / bounds.height);
    const scaledW = bounds.width * scale, scaledH = bounds.height * scale;
    scaler.style.width = `${bounds.width}px`;
    scaler.style.height = `${bounds.height}px`;
    scaler.style.left = `${(pageWpx - scaledW) / 2}px`;
    scaler.style.top = `${(pageHpx - scaledH) / 2}px`;
    scaler.style.transform = `scale(${scale})`;
    scaler.appendChild(clone);

    window.addEventListener("afterprint", () => root.remove(), { once: true });
    requestAnimationFrame(() => setTimeout(() => window.print(), 120));
  }

  function fitView(shell, nodes, mm, applyCamera) {
    const list = [...nodes.values()];
    if (!list.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    list.forEach(n => {
      minX = Math.min(minX, n.pos.x);
      minY = Math.min(minY, n.pos.y);
      maxX = Math.max(maxX, n.pos.x + n.w);
      maxY = Math.max(maxY, n.pos.y + n.h);
    });
    const margin = 90;
    minX -= margin; minY -= margin; maxX += margin; maxY += margin;
    const contentW = Math.max(1, maxX - minX);
    const contentH = Math.max(1, maxY - minY);
    const usableW = Math.max(200, shell.clientWidth - 28);
    const usableH = Math.max(200, shell.clientHeight - 28);
    const fit = clampZoom(Math.floor(100 * Math.min(usableW / contentW, usableH / contentH)) / 100);
    mm.zoom = fit;
    mm.panX = (shell.clientWidth - contentW * fit) / 2 - minX * fit;
    mm.panY = (shell.clientHeight - contentH * fit) / 2 - minY * fit;
    applyCamera();
  }

  function startForceLayout(nodes, cards, lib, mm, svg, stageWidth, stageHeight, onSettled = null) {
    stopAnimation();
    const cores = lib.cores || [];
    const tails = state.data.tails || [];
    const targets = new Map();
    tails.forEach((tail, ti) => {
      const n = nodes.get(`tail:${tail.code}`);
      if (n) targets.set(n.id, { x: 360 + ti * 315, y: 110 + (ti % 2) * 105 });
    });

    const clusterCols = state.mode === "single" ? 4 : (state.mode === "double" ? 3 : 1);
    const clusterXGap = 1120;
    const clusterYGap = 980;
    const firstY = 650;
    cores.forEach((core, ci) => {
      const col = ci % clusterCols;
      const row = Math.floor(ci / clusterCols);
      const ox = 150 + col * clusterXGap;
      const oy = firstY + row * clusterYGap;
      const iid = core.intermediateId || core.code;
      const coreNode = nodes.get(`core:${iid}`);
      if (coreNode) targets.set(coreNode.id, { x: ox, y: oy + 335 });

      const coreCards = cards.filter(c => c.core === core.code).sort((a, b) =>
        tails.findIndex(t => t.code === a.tailCode) - tails.findIndex(t => t.code === b.tailCode));
      coreCards.forEach((card, i) => {
        const cc = i % 3, rr = Math.floor(i / 3);
        targets.set(cardId(card), { x: ox + 330 + cc * 250, y: oy + rr * 285 });
      });
    });

    nodes.forEach(n => {
      if (!targets.has(n.id)) targets.set(n.id, { x: n.pos.x, y: n.pos.y });
    });

    const firstRun = mm.layoutVersion !== 7;
    if (firstRun) {
      mm.layoutVersion = 7;
      [...nodes.values()].forEach((n, i) => {
        const t = targets.get(n.id);
        n.pos.x = Math.max(40, Math.min(stageWidth - n.w - 40, t.x + (((i * 37) % 80) - 40)));
        n.pos.y = Math.max(40, Math.min(stageHeight - n.h - 40, t.y + (((i * 61) % 70) - 35)));
        mm.positions[n.id] = { x: n.pos.x, y: n.pos.y };
        n.el.style.left = `${n.pos.x}px`;
        n.el.style.top = `${n.pos.y}px`;
      });
    }

    let frame = 0;
    const step = () => {
      if (mm.layoutFrozen) {
        state.animation = null;
        return;
      }
      frame++;
      let maxDelta = 0;
      nodes.forEach(n => {
        const t = targets.get(n.id);
        if (!t) return;
        const dx = t.x - n.pos.x, dy = t.y - n.pos.y;
        maxDelta = Math.max(maxDelta, Math.abs(dx), Math.abs(dy));
        n.pos.x += dx * 0.13;
        n.pos.y += dy * 0.13;
        mm.positions[n.id] = { x: n.pos.x, y: n.pos.y };
        n.el.style.left = `${n.pos.x}px`;
        n.el.style.top = `${n.pos.y}px`;
      });
      drawEdges(svg, cards, lib, nodes);
      if (frame < 90 && maxDelta > 0.5) {
        state.animation = requestAnimationFrame(step);
      } else {
        nodes.forEach(n => {
          const t = targets.get(n.id);
          if (!t) return;
          n.pos.x = t.x; n.pos.y = t.y;
          mm.positions[n.id] = { x: t.x, y: t.y };
          n.el.style.left = `${t.x}px`;
          n.el.style.top = `${t.y}px`;
        });
        drawEdges(svg, cards, lib, nodes);
        state.animation = null;
        if (typeof onSettled === "function") onSettled();
      }
    };
    state.animation = requestAnimationFrame(step);
  }

  async function init() {
    try {
      const response = await fetch("./manual-data.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      state.data = await response.json();
      if(!state.data||!state.data.singleCore)throw Error("Published library data is missing");
      state.data.buildingBlocks=Array.isArray(state.data.buildingBlocks)?state.data.buildingBlocks:[];
      render();
    } catch (err) {
      app.replaceChildren();const box=$(app,"div","uil-error");$(box,"h2","","UREA Manual failed to load");$(box,"p","",String(err));button(box,"Retry",init);
    }
  }

  init();
})();
