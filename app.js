const DB_NAME="game-shelf-beta", DB_VERSION=1, STORE="games";
const $=id=>document.getElementById(id);
let db, games=[], toastTimer;
const fields=["title","platform","releaseDate","publisher","developer","genre","series","supportedLanguages","ageRating","playerCount","multiplayer","status","rating","description","notes"];
const fieldLabels={title:"タイトル",platform:"プラットフォーム",releaseDate:"発売日",publisher:"メーカー",developer:"開発会社",genre:"ジャンル",series:"シリーズ",supportedLanguages:"対応言語",ageRating:"年齢レーティング",playerCount:"プレイ人数",multiplayer:"マルチプレイ",status:"プレイ状況",rating:"評価",description:"作品説明",notes:"感想・メモ"};
function getProtectedFields(g){
  if(Array.isArray(g?.manualFields))return g.manualFields;
  return fields.filter(k=>String(g?.[k]??"").trim()!=="");
}
function renderProtectionInfo(g){
  const root=$("fieldProtectionInfo");if(!root)return;
  const protectedFields=getProtectedFields(g);
  root.innerHTML=`<strong>手動編集情報の保護</strong><p class="field-help">手入力した項目は、将来のAPI情報更新で自動上書きされないよう保護されます。既存の登録情報も手入力データとして扱います。</p><div class="gs-protected-list">${protectedFields.length?protectedFields.map(k=>`<span>${esc(fieldLabels[k]||k)}</span>`).join(""):'<span>現在、保護対象の項目はありません</span>'}</div>`;
}
// API連携実装時に使用する共通マージ処理。手動編集済みの項目はAPI値で上書きしない。
function mergeApiData(game,apiData,sourceInfo={}){
  const protectedSet=new Set(getProtectedFields(game));
  fields.forEach(k=>{
    if(Object.prototype.hasOwnProperty.call(apiData||{},k)&&!protectedSet.has(k))game[k]=String(apiData[k]??"").trim();
  });
  if(sourceInfo.source)game.apiSource=sourceInfo.source;
  if(sourceInfo.recordId)game.apiRecordId=String(sourceInfo.recordId);
  game.lastApiUpdatedAt=Date.now();
  game.updatedAt=Date.now();
  return game;
}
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
function imageEntries(g){
  const entries=[];
  if(g.cover) entries.push({id:"legacy-cover",blob:g.cover,name:"パッケージ画像",legacy:true});
  (g.images||[]).forEach((img,i)=>{if(img&&img.blob)entries.push({id:img.id||`image-${i}`,blob:img.blob,name:img.name||`画像${i+1}`,legacy:false});});
  return entries;
}
function primaryImage(g){
  const entries=imageEntries(g);
  return entries.find(x=>x.id===g.primaryImageId)||entries[0]||null;
}
function imageUrl(blob){return URL.createObjectURL(blob);}
function renderEditorImages(g){
  const root=$("existingImages");
  if(!root)return;
  const entries=g?imageEntries(g):[];
  if(!entries.length){root.innerHTML='<p class="field-help">登録済み画像はありません。</p>';return;}
  const main=primaryImage(g);
  root.innerHTML=entries.map((entry,i)=>`<div class="gs-edit-image">
    <img src="${imageUrl(entry.blob)}" alt="${esc(entry.name)}">
    <div class="gs-edit-image-actions">
      <span>${esc(entry.name)}${entry.id===main?.id?'（メイン）':''}</span>
      ${entry.id!==main?.id?`<button type="button" class="ghost" data-image-main="${esc(entry.id)}">メインに設定</button>`:'<span class="gs-image-current">メイン画像</span>'}
      <button type="button" class="danger ghost" data-image-delete="${esc(entry.id)}">削除</button>
    </div></div>`).join("");
}

function updateFilterOptions(id,key,label){const sel=$(id),old=sel.value,values=[...new Set(games.map(g=>String(g[key]||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));sel.innerHTML=`<option value="">${label}</option>`+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");sel.value=values.includes(old)?old:"";}
function updateSuggestions(id,values){const list=$(id);if(!list)return;const unique=[...new Set(values.map(v=>String(v||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));list.innerHTML=unique.map(v=>`<option value="${esc(v)}"></option>`).join("");}
function refreshFormSuggestions(){updateSuggestions("publisherSuggestions",games.map(g=>g.publisher));updateSuggestions("developerSuggestions",games.map(g=>g.developer));updateSuggestions("genreSuggestions",games.map(g=>g.genre));updateSuggestions("seriesSuggestions",games.map(g=>g.series));updateSuggestions("groupSuggestions",games.flatMap(g=>g.groups||[]));}
function render(){updateFilterOptions("platformFilter","platform","すべての機種");updateFilterOptions("publisherFilter","publisher","すべてのメーカー");updateFilterOptions("developerFilter","developer","すべての開発会社");updateFilterOptions("genreFilter","genre","すべてのジャンル");const groupSel=$("groupFilter"),oldGroup=groupSel.value,groups=[...new Set(games.flatMap(g=>g.groups||[]).map(x=>String(x).trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));groupSel.innerHTML='<option value="">すべてのグループ</option>'+groups.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");groupSel.value=groups.includes(oldGroup)?oldGroup:"";const a=filtered(),root=$("collection");root.style.gridTemplateColumns=`repeat(${$("columnsSelect").value},minmax(0,1fr))`;root.innerHTML=a.map(g=>{const main=primaryImage(g);return `<article class="game-card" data-id="${g.id}"><div class="cover-wrap">${main?`<img src="${imageUrl(main.blob)}" alt="${esc(g.title)}の画像">`:placeholder(g.title)}</div><div class="game-title">${esc(g.title)}</div><div class="game-sub">${esc(g.platform)} ・ ${esc(formatYear(g.releaseDate))}</div></article>`;}).join("");$("countLabel").textContent=`${a.length}本 / ${games.length}本`;$("emptyState").hidden=games.length!==0;$("noResults").hidden=games.length===0||a.length!==0;root.hidden=games.length===0||a.length===0;root.querySelectorAll(".game-card").forEach(el=>el.addEventListener("click",()=>openDetail(el.dataset.id)));}

let detailGameId=null, listScrollY=0;
function detailField(label,value){
  if(value===undefined||value===null||String(value).trim()==="")return "";
  return `<div class="gs-detail-field"><span class="gs-detail-label">${esc(label)}</span><div class="gs-detail-value">${esc(value)}</div></div>`;
}
function openDetail(id){
  const g=games.find(x=>x.id===id); if(!g)return;
  if($("detailView").hidden)listScrollY=window.scrollY;
  detailGameId=id;
  $("collection").hidden=true; $("emptyState").hidden=true; $("noResults").hidden=true;
  document.querySelector(".toolbar").hidden=true;
  $("detailView").hidden=false;
  const entries=imageEntries(g),main=primaryImage(g);
  const cover=main?`<img class="gs-detail-cover" src="${imageUrl(main.blob)}" alt="${esc(g.title)}の画像">`:`<div class="gs-detail-placeholder">${placeholder(g.title)}</div>`;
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
    ${entries.length?`<section class="gs-detail-section"><h3>画像（${entries.length}枚）</h3><div class="gs-gallery">${entries.map((entry,i)=>`<button type="button" class="gs-gallery-item ${entry.id===main?.id?'is-main':''}" data-gallery-main="${esc(entry.id)}" aria-label="${esc(entry.name)}をメイン画像に設定"><img src="${imageUrl(entry.blob)}" alt="${esc(entry.name)}"><span>${entry.id===main?.id?'メイン':esc(entry.name)}</span></button>`).join("")}</div><p class="field-help">画像をタップするとメイン画像を切り替えられます。</p></section>`:""}
    ${g.description?`<section class="gs-detail-section"><h3>作品説明</h3><div class="gs-detail-notes">${esc(g.description)}</div></section>`:""}
    ${g.notes?`<section class="gs-detail-section"><h3>感想・メモ</h3><div class="gs-detail-notes">${esc(g.notes)}</div></section>`:""}
    ${(g.groups||[]).length?`<section class="gs-detail-section"><h3>グループ</h3><div class="gs-detail-badges">${g.groups.map(x=>`<span class="gs-detail-badge">${esc(x)}</span>`).join("")}</div></section>`:""}
    <section class="gs-detail-section"><h3>情報管理</h3><div class="gs-detail-grid">
      ${detailField("情報の登録元",g.apiSource?`API連携（${g.apiSource}）`:"手動登録")}
      ${detailField("API最終更新",g.lastApiUpdatedAt?new Date(g.lastApiUpdatedAt).toLocaleString("ja-JP"):"未更新")}
      ${detailField("手動保護項目",getProtectedFields(g).map(k=>fieldLabels[k]||k).join("、")||"なし")}
    </div></section>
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

function openEditor(id){
  const g=games.find(x=>x.id===id);
  refreshFormSuggestions();$("gameForm").reset();$("gameId").value=g?.id||"";
  $("dialogTitle").textContent=g?"ゲーム情報を編集":"ゲームを登録";
  $("dialogEyebrow").textContent=g?"EDIT COLLECTION ITEM":"NEW COLLECTION ITEM";
  $("deleteBtn").hidden=!g;
  fields.forEach(k=>$(k).value=g?.[k]|| (k==="status"?"未プレイ":""));
  $("groups").value=(g?.groups||[]).join(", ");
  $("cover").value="";$("galleryFiles").value="";
  renderEditorImages(g);renderProtectionInfo(g);
  $("gameDialog").showModal();
}
async function refresh(){games=await allGames();render();if(detailGameId && !$("detailView").hidden){const g=games.find(x=>x.id===detailGameId);if(g)openDetail(detailGameId);else closeDetail();}}
$("detailBack").onclick=closeDetail;$("detailEdit").onclick=()=>{const id=detailGameId;closeDetail();openEditor(id);};
$("existingImages").addEventListener("click",async e=>{
  const mainBtn=e.target.closest("[data-image-main]"),deleteBtn=e.target.closest("[data-image-delete]");
  const id=$("gameId").value,g=games.find(x=>x.id===id);if(!g)return;
  if(mainBtn){g.primaryImageId=mainBtn.dataset.imageMain;g.updatedAt=Date.now();await saveGame(g);await refresh();renderEditorImages(g);notify("メイン画像を変更しました");}
  if(deleteBtn){
    const imageId=deleteBtn.dataset.imageDelete;
    if(!confirm("この画像を削除しますか？"))return;
    if(imageId==="legacy-cover")g.cover=null;
    else g.images=(g.images||[]).filter(x=>x.id!==imageId);
    if(g.primaryImageId===imageId)g.primaryImageId=null;
    g.updatedAt=Date.now();await saveGame(g);await refresh();renderEditorImages(g);notify("画像を削除しました");
  }
});
$("detailContent").addEventListener("click",async e=>{
  const btn=e.target.closest("[data-gallery-main]");if(!btn)return;
  const g=games.find(x=>x.id===detailGameId);if(!g)return;
  g.primaryImageId=btn.dataset.galleryMain;g.updatedAt=Date.now();
  await saveGame(g);await refresh();notify("メイン画像を変更しました");
});
$("addBtn").onclick=()=>openEditor();$("emptyAddBtn").onclick=()=>openEditor();$("closeDialog").onclick=$("cancelBtn").onclick=()=>$("gameDialog").close();
async function handleSave(e){
  if(e){e.preventDefault();e.stopPropagation();}
  const btn=$("saveBtn");
  if(btn.disabled)return;
  btn.disabled=true;
  try{
    const id=$("gameId").value||crypto.randomUUID(),old=games.find(g=>g.id===id);
    const g={...(old||{}),id,createdAt:old?.createdAt||Date.now(),updatedAt:Date.now()};
    const manualFields=new Set(getProtectedFields(old));
    fields.forEach(k=>{
      const value=$(k).value.trim();
      if(!old&&value!=="")manualFields.add(k);
      else if(old&&value!==String(old[k]??""))manualFields.add(k);
      g[k]=value;
    });
    g.manualFields=[...manualFields];
    g.groups=$("groups").value.split(",").map(x=>x.trim()).filter(Boolean);
    const file=$("cover").files[0];
    if(file){
      if(!file.type.startsWith("image/")){notify("パッケージ画像は画像ファイルを選択してください");return;}
      g.cover=file;
      if(!g.primaryImageId)g.primaryImageId="legacy-cover";
    }
    const added=[...$("galleryFiles").files];
    if(added.some(f=>!f.type.startsWith("image/"))){notify("追加画像は画像ファイルを選択してください");return;}
    g.images=Array.isArray(g.images)?g.images:[];
    added.forEach((f,i)=>g.images.push({id:crypto.randomUUID(),blob:f,name:f.name||`追加画像${g.images.length+i+1}`}));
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

// バックアップ書き出し専用。IndexedDBのデータは読み取るだけで変更しない。
function blobToBackupValue(blob){
  if(!blob)return Promise.resolve(null);
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve({
      dataUrl:reader.result,
      type:blob.type||"application/octet-stream",
      size:blob.size||0
    });
    reader.onerror=()=>reject(reader.error||new Error("画像の読み込みに失敗しました"));
    reader.readAsDataURL(blob);
  });
}
async function createBackupPayload(){
  const snapshot=await allGames();
  const backedUpGames=await Promise.all(snapshot.map(async game=>{
    const copy={...game};
    if(game.cover instanceof Blob)copy.cover=await blobToBackupValue(game.cover);
    if(Array.isArray(game.images)){
      copy.images=await Promise.all(game.images.map(async image=>{
        if(!image)return image;
        return {...image,blob:image.blob instanceof Blob?await blobToBackupValue(image.blob):image.blob??null};
      }));
    }
    return copy;
  }));
  return {
    format:"game-shelf-backup",
    formatVersion:1,
    createdAt:new Date().toISOString(),
    gameCount:backedUpGames.length,
    games:backedUpGames
  };
}
async function exportBackup(){
  const button=$("backupBtn");
  if(button.disabled)return;
  button.disabled=true;
  const originalText=button.textContent;
  button.textContent="作成中…";
  try{
    const payload=await createBackupPayload();
    const json=JSON.stringify(payload);
    const fileName=`game-shelf-backup-${new Date().toISOString().slice(0,10)}.json`;
    const file=new File([json],fileName,{type:"application/json"});
    if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
      await navigator.share({files:[file],title:"Game Shelf バックアップ"});
      notify(`${payload.gameCount}本分のバックアップを共有しました`);
    }else{
      const url=URL.createObjectURL(file);
      const link=document.createElement("a");
      link.href=url;
      link.download=fileName;
      link.style.display="none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      notify(`${payload.gameCount}本分のバックアップを作成しました`);
    }
  }catch(error){
    if(error&&error.name==="AbortError"){
      notify("バックアップの共有をキャンセルしました");
    }else{
      console.error("Backup export failed:",error);
      notify("バックアップに失敗しました。空き容量や画像サイズを確認してください");
    }
  }finally{
    button.disabled=false;
    button.textContent=originalText;
  }
}

$("backupBtn").addEventListener("click",exportBackup);
(async()=>{try{db=await openDB();$("sortSelect").value=localStorage.getItem("gs-sort")||"registered-desc";$("columnsSelect").value=localStorage.getItem("gs-cols")||"4";await refresh();if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(()=>{});}catch(e){console.error(e);notify("データベースを初期化できませんでした");}})();
