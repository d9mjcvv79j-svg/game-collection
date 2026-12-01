const DB_NAME="game-shelf-beta", DB_VERSION=1, STORE="games";
const $=id=>document.getElementById(id);
let db, games=[], toastTimer;
const fields=["title","platform","releaseDate","publisher","developer","genre","series","supportedLanguages","ageRating","playerCount","multiplayer","status","rating","description","notes"];
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,DB_VERSION);req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains(STORE))d.createObjectStore(STORE,{keyPath:"id"});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function tx(mode="readonly"){return db.transaction(STORE,mode).objectStore(STORE);}
function allGames(){return new Promise((resolve,reject)=>{const r=tx().getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error);});}
function saveGame(g){return new Promise((resolve,reject)=>{const r=tx("readwrite").put(g);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});}
function deleteGame(id){return new Promise((resolve,reject)=>{const r=tx("readwrite").delete(id);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function notify(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),2300);}
function formatYear(d){return d?String(d).slice(0,4):"発売年不明";}
function filtered(){const q=$("searchInput").value.trim().toLowerCase(),p=$("platformFilter").value,s=$("statusFilter").value,pub=$("publisherFilter").value,dev=$("developerFilter").value,genre=$("genreFilter").value,group=$("groupFilter").value,sort=$("sortSelect").value;let a=games.filter(g=>(!p||g.platform===p)&&(!s||g.status===s)&&(!pub||g.publisher===pub)&&(!dev||g.developer===dev)&&(!genre||g.genre===genre)&&(!group||(g.groups||[]).includes(group)));if(q)a=a.filter(g=>[...fields,...(g.groups||[])].some(k=>String(g[k]||"").toLowerCase().includes(q)));a.sort((x,y)=>{if(sort==="title-asc")return x.title.localeCompare(y.title,"ja");if(sort==="release-asc")return (x.releaseDate||"9999").localeCompare(y.releaseDate||"9999");if(sort==="release-desc")return (y.releaseDate||"").localeCompare(x.releaseDate||"");if(sort==="registered-asc")return x.createdAt-y.createdAt;return y.createdAt-x.createdAt;});return a;}
function placeholder(title){return `<div class="placeholder"><span class="pmark">GAME SHELF</span><span class="ptitle">${esc(title||"NO IMAGE")}</span></div>`;}
function updateFilterOptions(id,key,label){const sel=$(id),old=sel.value,values=[...new Set(games.map(g=>String(g[key]||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));sel.innerHTML=`<option value="">${label}</option>`+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");sel.value=values.includes(old)?old:"";}
function updateSuggestions(id,values){const list=$(id);if(!list)return;const unique=[...new Set(values.map(v=>String(v||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));list.innerHTML=unique.map(v=>`<option value="${esc(v)}"></option>`).join("");}
function refreshFormSuggestions(){updateSuggestions("publisherSuggestions",games.map(g=>g.publisher));updateSuggestions("developerSuggestions",games.map(g=>g.developer));updateSuggestions("genreSuggestions",games.map(g=>g.genre));updateSuggestions("seriesSuggestions",games.map(g=>g.series));updateSuggestions("groupSuggestions",games.flatMap(g=>g.groups||[]));}
function render(){updateFilterOptions("platformFilter","platform","すべての機種");updateFilterOptions("publisherFilter","publisher","すべてのメーカー");updateFilterOptions("developerFilter","developer","すべての開発会社");updateFilterOptions("genreFilter","genre","すべてのジャンル");const groupSel=$("groupFilter"),oldGroup=groupSel.value,groups=[...new Set(games.flatMap(g=>g.groups||[]).map(x=>String(x).trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));groupSel.innerHTML='<option value="">すべてのグループ</option>'+groups.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");groupSel.value=groups.includes(oldGroup)?oldGroup:"";const a=filtered(),root=$("collection");root.style.gridTemplateColumns=`repeat(${$("columnsSelect").value},minmax(0,1fr))`;root.innerHTML=a.map(g=>`<article class="game-card" data-id="${g.id}"><div class="cover-wrap">${g.cover?`<img src="${URL.createObjectURL(g.cover)}" alt="${esc(g.title)}のパッケージ画像">`:placeholder(g.title)}</div><div class="game-title">${esc(g.title)}</div><div class="game-sub">${esc(g.platform)} ・ ${esc(formatYear(g.releaseDate))}</div></article>`).join("");$("countLabel").textContent=`${a.length}本 / ${games.length}本`;$("emptyState").hidden=games.length!==0;$("noResults").hidden=games.length===0||a.length!==0;root.hidden=games.length===0||a.length===0;root.querySelectorAll(".game-card").forEach(el=>el.addEventListener("click",()=>openDetail(el.dataset.id)));}

let detailGameId=null, listScrollY=0;
function detailField(label,value){
  if(value===undefined||value===null||String(value).trim()==="")return "";
  return `<div class="gs-detail-field"><span class="gs-detail-label">${esc(label)}</span><div class="gs-detail-value">${esc(value)}</div></div>`;
}
function openDetail(id){
  const g=games.find(x=>x.id===id); if(!g)return;
  detailGameId=id; listScrollY=window.scrollY;
  $("collection").hidden=true; $("emptyState").hidden=true; $("noResults").hidden=true;
  document.querySelector(".toolbar").hidden=true;
  $("detailView").hidden=false;
  const cover=g.cover?`<img class="gs-detail-cover" src="${URL.createObjectURL(g.cover)}" alt="${esc(g.title)}のパッケージ画像">`:`<div class="gs-detail-placeholder">${placeholder(g.title)}</div>`;
  const badges=[g.status,g.rating].filter(Boolean).map(x=>`<span class="gs-detail-badge">${esc(x)}</span>`).join("");
  $("detailContent").innerHTML=`
    <div class="gs-detail-hero">
      <div>${cover}</div>
      <div>
        <h1 class="gs-detail-title">${esc(g.title)}</h1>
        <p class="gs-detail-sub">${esc(g.platform||"機種未設定")} ・ ${esc(formatYear(g.releaseDate))}</p>
        <div class="gs-detail-badges">${badges}</div>
        ${detailField("メーカー",g.publisher)}
        ${detailField("開発会社",g.developer)}
        ${detailField("ジャンル",g.genre)}
        ${detailField("シリーズ",g.series)}
        ${detailField("対応言語",g.supportedLanguages)}
        ${detailField("年齢レーティング",g.ageRating)}
        ${detailField("プレイ人数",g.playerCount)}
        ${detailField("マルチプレイ",g.multiplayer)}
      </div>
    </div>
    ${g.description?`<section class="gs-detail-section"><h3>作品説明</h3><div class="gs-detail-notes">${esc(g.description)}</div></section>`:""}
    ${g.notes?`<section class="gs-detail-section"><h3>感想・メモ</h3><div class="gs-detail-notes">${esc(g.notes)}</div></section>`:""}
    ${(g.groups||[]).length?`<section class="gs-detail-section"><h3>グループ</h3><div class="gs-detail-badges">${g.groups.map(x=>`<span class="gs-detail-badge">${esc(x)}</span>`).join("")}</div></section>`:""}
    <section class="gs-detail-section"><h3>登録情報</h3><div class="gs-detail-grid">
      ${detailField("登録日時",g.createdAt?new Date(g.createdAt).toLocaleString("ja-JP"):"")}
      ${detailField("最終更新",g.updatedAt?new Date(g.updatedAt).toLocaleString("ja-JP"):"")}
    </div></section>`;
  window.scrollTo(0,0);
}
function closeDetail(){
  $("detailView").hidden=true;
  $("detailContent").innerHTML="";
  document.querySelector(".toolbar").hidden=false;
  const hasResults=filtered().length>0;
  $("collection").hidden=games.length===0||!hasResults;
  $("noResults").hidden=games.length===0||hasResults;
  $("emptyState").hidden=games.length!==0;
  window.scrollTo(0,listScrollY);
}

function openEditor(id){const g=games.find(x=>x.id===id);refreshFormSuggestions();$("gameForm").reset();$("gameId").value=g?.id||"";$("dialogTitle").textContent=g?"ゲーム情報を編集":"ゲームを登録";$("dialogEyebrow").textContent=g?"EDIT COLLECTION ITEM":"NEW COLLECTION ITEM";$("deleteBtn").hidden=!g;fields.forEach(k=>$(k).value=g?.[k]|| (k==="status"?"未プレイ":""));$("groups").value=(g?.groups||[]).join(", ");$("cover").value="";$("gameDialog").showModal();}
async function refresh(){games=await allGames();render();if(detailGameId && !$("detailView").hidden){const g=games.find(x=>x.id===detailGameId);if(g)openDetail(detailGameId);else closeDetail();}}
$("detailBack").onclick=closeDetail;$("detailEdit").onclick=()=>{const id=detailGameId;closeDetail();openEditor(id);};
$("addBtn").onclick=()=>openEditor();$("emptyAddBtn").onclick=()=>openEditor();$("closeDialog").onclick=$("cancelBtn").onclick=()=>$("gameDialog").close();
async function handleSave(e){
  if(e){e.preventDefault();e.stopPropagation();}
  const btn=$("saveBtn");
  if(btn.disabled)return;
  btn.disabled=true;
  try{
    const id=$("gameId").value||crypto.randomUUID(),old=games.find(g=>g.id===id);
    const g={...(old||{}),id,createdAt:old?.createdAt||Date.now(),updatedAt:Date.now()};
    fields.forEach(k=>g[k]=$(k).value.trim());
    g.groups=$("groups").value.split(",").map(x=>x.trim()).filter(Boolean);
    const file=$("cover").files[0];
    if(file){
      if(!file.type.startsWith("image/")){notify("画像ファイルを選択してください");return;}
      g.cover=file;
    }
    await saveGame(g);
    $("gameDialog").close();
    await refresh();
    notify(old?"変更を保存しました":"ゲームを登録しました");
  }catch(err){
    console.error("Save failed:",err);
    notify("保存に失敗しました。画像サイズやブラウザの状態を確認してください");
  }finally{btn.disabled=false;}
}
$("gameForm").addEventListener("submit",handleSave);
$("saveBtn").addEventListener("click",handleSave);
$("deleteBtn").onclick=async()=>{const id=$("gameId").value;if(!id)return;if(confirm("このゲームをコレクションから削除しますか？")){await deleteGame(id);$("gameDialog").close();await refresh();notify("削除しました");}};
["searchInput","platformFilter","statusFilter","publisherFilter","developerFilter","genreFilter","groupFilter","sortSelect","columnsSelect"].forEach(id=>$(id).addEventListener(id==="searchInput"?"input":"change",()=>{if(id==="sortSelect")localStorage.setItem("gs-sort",$(id).value);if(id==="columnsSelect")localStorage.setItem("gs-cols",$(id).value);render();}));
(async()=>{try{db=await openDB();$("sortSelect").value=localStorage.getItem("gs-sort")||"registered-desc";$("columnsSelect").value=localStorage.getItem("gs-cols")||"4";await refresh();if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(()=>{});}catch(e){console.error(e);notify("データベースを初期化できませんでした");}})();
