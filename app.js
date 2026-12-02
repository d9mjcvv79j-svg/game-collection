const DB_NAME="game-shelf-beta", DB_VERSION=1, STORE="games";
const $=id=>document.getElementById(id);
let db, games=[], toastTimer, bulkMode=false;
const selectedIds=new Set();
const fields=["title","platform","releaseDate","publisher","developer","genre","series","supportedLanguages","status","description","notes"];
const fieldLabels={title:"タイトル",platform:"プラットフォーム",releaseDate:"発売日",publisher:"パブリッシャー",developer:"ディベロッパー",genre:"ジャンル",series:"シリーズ",supportedLanguages:"対応言語",status:"プレイ状況",description:"作品説明",notes:"作品説明・感想メモ"};
function getProtectedFields(g){
  if(Array.isArray(g?.manualFields))return g.manualFields.filter(k=>fields.includes(k));
  return fields.filter(k=>String(g?.[k]??"").trim()!=="");
}
function renderProtectionInfo(g){
  const root=$("fieldProtectionInfo");if(!root)return;
  const protectedFields=getProtectedFields(g);
  root.innerHTML=`<strong>手動編集情報の保護</strong><div class="gs-protected-list">${protectedFields.length?protectedFields.map(k=>`<span>${esc(fieldLabels[k]||k)}</span>`).join(""):'<span>保護対象なし</span>'}</div>`;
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
function saveGame(g){
  return new Promise((resolve,reject)=>{
    let transaction;
    try{
      transaction=db.transaction(STORE,"readwrite");
      transaction.objectStore(STORE).put(g);
    }catch(error){reject(error);return;}
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error||new Error("IndexedDB transaction error"));
    transaction.onabort=()=>reject(transaction.error||new Error("IndexedDB transaction aborted"));
  });
}
function deleteGame(id){return new Promise((resolve,reject)=>{const r=tx("readwrite").delete(id);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function notify(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),2300);}
function formatYear(d){return d?String(d).slice(0,4):"発売年不明";}
function filtered(){const q=$("searchInput").value.trim().toLowerCase(),p=$("platformFilter").value,s=$("statusFilter").value,pub=$("publisherFilter").value,dev=$("developerFilter").value,genre=$("genreFilter").value,series=$("seriesFilter").value,group=$("groupFilter").value,sort=$("sortSelect").value;let a=games.filter(g=>(!p||g.platform===p)&&(!s||g.status===s)&&(!pub||g.publisher===pub)&&(!dev||g.developer===dev)&&(!genre||g.genre===genre)&&(!series||String(g.series||"").trim()===series)&&(!group||(g.groups||[]).includes(group)));if(q)a=a.filter(g=>[...fields,...(g.groups||[])].some(k=>String(g[k]||"").toLowerCase().includes(q)));a.sort((x,y)=>{if(sort==="title-asc")return x.title.localeCompare(y.title,"ja");if(sort==="release-asc")return (x.releaseDate||"9999").localeCompare(y.releaseDate||"9999");if(sort==="release-desc")return (y.releaseDate||"").localeCompare(x.releaseDate||"");if(sort==="registered-asc")return x.createdAt-y.createdAt;return y.createdAt-x.createdAt;});return a;}
function placeholder(title){return `<div class="placeholder"><span class="pmark">GAME SHELF</span><span class="ptitle">${esc(title||"NO IMAGE")}</span></div>`;}
function imageEntries(g){
  // 画面で扱う画像はパッケージ画像1枚のみ。
  // 過去の追加画像データ(g.images)は削除せず、バックアップにも保持する。
  return g?.cover?[{id:"legacy-cover",blob:g.cover,name:"パッケージ画像",legacy:true}]:[];
}
function primaryImage(g){return imageEntries(g)[0]||null;}
function imageUrl(imageData){
  // Safari向けに新規保存するData URLと、旧データのBlobの両方に対応。
  return typeof imageData==="string"?imageData:URL.createObjectURL(imageData);
}
function fileToDataUrl(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result||""));
    reader.onerror=()=>reject(reader.error||new Error("画像ファイルを読み込めませんでした"));
    reader.readAsDataURL(file);
  });
}
// iPhoneで選択した大きな画像を縮小・圧縮してから保存する。
// 変換後の方が大きい場合やブラウザが画像を変換できない場合は元画像を保持する。
async function fileToOptimizedDataUrl(file){
  const maxEdge=1600, quality=0.86;
  let image=null, bitmap=null, objectUrl=null;
  try{
    if(typeof createImageBitmap==="function"){
      bitmap=await createImageBitmap(file);
      image=bitmap;
    }else{
      image=await new Promise((resolve,reject)=>{
        const img=new Image();
        objectUrl=URL.createObjectURL(file);
        img.onload=()=>resolve(img);
        img.onerror=()=>reject(new Error("画像を開けませんでした"));
        img.src=objectUrl;
      });
    }
    const width=image.width||image.naturalWidth;
    const height=image.height||image.naturalHeight;
    if(!width||!height)throw new Error("画像サイズを取得できませんでした");
    const scale=Math.min(1,maxEdge/Math.max(width,height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    const context=canvas.getContext("2d");
    if(!context)throw new Error("画像処理を開始できませんでした");
    // JPEG化で透過部分が黒くならないよう、白背景を敷く。
    context.fillStyle="#ffffff";
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const optimized=canvas.toDataURL("image/jpeg",quality);
    const optimizedBytes=Math.max(0,Math.round((optimized.length-optimized.indexOf(",")-1)*3/4));
    return optimizedBytes<file.size?optimized:await fileToDataUrl(file);
  }catch(error){
    console.warn("Image optimization skipped; keeping original image:",error);
    return await fileToDataUrl(file);
  }finally{
    if(bitmap&&typeof bitmap.close==="function")bitmap.close();
    if(objectUrl)URL.revokeObjectURL(objectUrl);
  }
}

function updateFilterOptions(id,key,label){const sel=$(id),old=sel.value,values=[...new Set(games.map(g=>String(g[key]||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));sel.innerHTML=`<option value="">${label}</option>`+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");sel.value=values.includes(old)?old:"";}
function updateSuggestions(id,values){const list=$(id);if(!list)return;const unique=[...new Set(values.map(v=>String(v||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));list.innerHTML=unique.map(v=>`<option value="${esc(v)}"></option>`).join("");}
function refreshFormSuggestions(){updateSuggestions("publisherSuggestions",games.map(g=>g.publisher));updateSuggestions("developerSuggestions",games.map(g=>g.developer));updateSuggestions("genreSuggestions",games.map(g=>g.genre));updateSuggestions("seriesSuggestions",games.map(g=>g.series));updateSuggestions("groupSuggestions",games.flatMap(g=>g.groups||[]));}
function updateFilterSummary(){
  const ids=["platformFilter","statusFilter","publisherFilter","developerFilter","genreFilter","seriesFilter","groupFilter"];
  const active=ids.filter(id=>$(id).value).length;
  const label=$("activeFilterCount");
  if(label)label.textContent=active?`${active}件適用中`:"未設定";
}
function render(){
  updateFilterOptions("platformFilter","platform","すべての機種");
  updateFilterOptions("publisherFilter","publisher","すべてのパブリッシャー");
  updateFilterOptions("developerFilter","developer","すべてのディベロッパー");
  updateFilterOptions("genreFilter","genre","すべてのジャンル");
  updateFilterOptions("seriesFilter","series","すべてのシリーズ");
  const groupSel=$("groupFilter"),oldGroup=groupSel.value;
  const groups=[...new Set(games.flatMap(g=>g.groups||[]).map(x=>String(x).trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));
  groupSel.innerHTML='<option value="">すべてのグループ</option>'+groups.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  groupSel.value=groups.includes(oldGroup)?oldGroup:"";
  updateFilterSummary();
  const a=filtered(),root=$("collection");
  root.style.gridTemplateColumns=`repeat(${$("columnsSelect").value},minmax(0,1fr))`;
  root.innerHTML=a.map(g=>{
    const main=primaryImage(g),selected=selectedIds.has(g.id);
    return `<article class="game-card${selected?" is-selected":""}" data-id="${esc(g.id)}">
      ${bulkMode?`<label class="game-select"><input type="checkbox" data-select-id="${esc(g.id)}" ${selected?"checked":""}><span>選択</span></label>`:""}
      <div class="cover-wrap">${main?`<img src="${imageUrl(main.blob)}" alt="${esc(g.title)}の画像">`:placeholder(g.title)}</div>
      <div class="game-title">${esc(g.title)}</div><div class="game-sub">${esc(g.platform)} ・ ${esc(formatYear(g.releaseDate))}</div>
    </article>`;
  }).join("");
  $("countLabel").textContent=`${a.length}本 / ${games.length}本`;
  $("emptyState").hidden=games.length!==0;$("noResults").hidden=games.length===0||a.length!==0;root.hidden=games.length===0||a.length===0;
  $("bulkToolbar").hidden=!bulkMode;$("bulkModeBtn").textContent=bulkMode?"選択モード終了":"一括編集";$("bulkSelectedCount").textContent=`${selectedIds.size}本選択中`;
  root.querySelectorAll(".game-card").forEach(el=>el.addEventListener("click",event=>{
    if(bulkMode){if(event.target.closest("input"))return;const id=el.dataset.id;selectedIds.has(id)?selectedIds.delete(id):selectedIds.add(id);render();}
    else openDetail(el.dataset.id);
  }));
  root.querySelectorAll("[data-select-id]").forEach(input=>input.addEventListener("change",()=>{
    input.checked?selectedIds.add(input.dataset.selectId):selectedIds.delete(input.dataset.selectId);render();
  }));
}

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
  const badges=[g.status].filter(Boolean).map(x=>`<span class="gs-detail-badge">${esc(x)}</span>`).join("");
  $("detailContent").innerHTML=`
    <div class="gs-detail-hero">
      <div>${cover}</div>
      <div>
        <h1 class="gs-detail-title">${esc(g.title)}</h1>
        <p class="gs-detail-sub">${esc(g.platform||"機種未設定")} ・ ${esc(formatYear(g.releaseDate))}</p>
        <div class="gs-detail-badges">${badges}</div>
        ${detailField("パブリッシャー",g.publisher)}
        ${detailField("ディベロッパー",g.developer)}
        ${detailField("ジャンル",g.genre)}
        ${detailField("シリーズ",g.series)}
        ${detailField("対応言語",g.supportedLanguages)}
      </div>
    </div>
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

function countValues(values){
  const counts=new Map();
  values.forEach(value=>{const key=String(value||"").trim()||"未設定";counts.set(key,(counts.get(key)||0)+1);});
  return [...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"ja"));
}
function statsBarPanel(title,entries,total){
  const rows=entries.length?entries.map(([label,count])=>{
    const percent=total?Math.round(count/total*100):0;
    return `<div class="gs-stat-row"><span>${esc(label)}</span><strong>${count}本（${percent}%）</strong></div><div class="gs-stat-track"><div class="gs-stat-fill" style="width:${percent}%"></div></div>`;
  }).join(""):'<p class="gs-stats-empty">データがありません</p>';
  return `<section class="gs-stats-panel"><h2>${esc(title)}</h2>${rows}</section>`;
}
function renderStats(){
  const total=games.length;
  const completed=games.filter(g=>g.status==="クリア済み").length;
  const withImages=games.filter(g=>imageEntries(g).length>0).length;
  const platformOrder=["PS5","PS4","Nintendo Switch 2","Nintendo Switch","Xbox Series X/S","Xbox One","その他"];
  const platforms=countValues(games.map(g=>g.platform));
  platforms.sort((a,b)=>{
    const ai=platformOrder.indexOf(a[0]),bi=platformOrder.indexOf(b[0]);
    return (ai<0?999:ai)-(bi<0?999:bi)||b[1]-a[1];
  });
  const statusOrder=["未プレイ","プレイ中","クリア済み","中断","積みゲー","未クリアで終了","未設定"];
  const statuses=countValues(games.map(g=>g.status));
  statuses.sort((a,b)=>statusOrder.indexOf(a[0])-statusOrder.indexOf(b[0]));
  const genres=countValues(games.map(g=>g.genre)).slice(0,8);
  const publishers=countValues(games.map(g=>g.publisher)).filter(x=>x[0]!=="未設定").slice(0,8);
  const completion=total?Math.round(completed/total*100):0;
  $("statsContent").innerHTML=`
    <div class="gs-stats-summary">
      <div class="gs-stat-card"><small>所有タイトル数</small><strong>${total}本</strong></div>
      <div class="gs-stat-card"><small>クリア済み</small><strong>${completed}本 <span style="font-size:.9rem;font-weight:500;opacity:.7">（${completion}%）</span></strong></div>
      <div class="gs-stat-card"><small>画像登録済み</small><strong>${withImages}本</strong></div>
    </div>
    <div class="gs-stats-grid">
      ${statsBarPanel("プラットフォーム別",platforms,total)}
      ${statsBarPanel("プレイ状況別",statuses,total)}
      ${statsBarPanel("ジャンル別（上位8件）",genres,total)}
      ${statsBarPanel("シリーズ別（上位8件）",countValues(games.map(g=>g.series)).filter(x=>x[0]!=="未設定").slice(0,8),total)}
      ${statsBarPanel("パブリッシャー別（上位8件）",publishers,total)}
    </div>`;
}
function openStats(){
  if(!$("statsView").hidden)return;
  if(!$("detailView").hidden)closeDetail();
  $("statsView").hidden=false;
  $("collection").hidden=true;$("emptyState").hidden=true;$("noResults").hidden=true;
  document.querySelector(".toolbar").hidden=true;
  renderStats();window.scrollTo(0,0);
}
function closeStats(){
  $("statsView").hidden=true;
  document.querySelector(".toolbar").hidden=false;
  const hasResults=filtered().length>0;
  $("collection").hidden=games.length===0||!hasResults;
  $("noResults").hidden=games.length===0||hasResults;
  $("emptyState").hidden=games.length!==0;
  window.scrollTo(0,0);
}

function openEditor(id){
  const g=games.find(x=>x.id===id);
  refreshFormSuggestions();$("gameForm").reset();$("gameId").value=g?.id||"";
  $("dialogTitle").textContent=g?"ゲーム情報を編集":"ゲームを登録";
  $("dialogEyebrow").textContent=g?"EDIT COLLECTION ITEM":"NEW COLLECTION ITEM";
  $("deleteBtn").hidden=!g;
  fields.forEach(k=>$(k).value=g?.[k]|| (k==="status"?"未プレイ":""));
  $("groups").value=(g?.groups||[]).join(", ");
  $("cover").value="";
  renderProtectionInfo(g);
  $("gameDialog").showModal();
}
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
    const enteredTitle=$("title").value.trim().normalize("NFKC").toLocaleLowerCase("ja");
    const enteredPlatform=$("platform").value.trim();
    const duplicate=games.find(item=>item.id!==id&&item.platform===enteredPlatform&&String(item.title||"").trim().normalize("NFKC").toLocaleLowerCase("ja")===enteredTitle);
    if(duplicate&&!confirm(`同じプラットフォームに同名のゲームが既に登録されています。\n\n${duplicate.title}（${duplicate.platform}）\n\n重複して登録しますか？`))return;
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
      if(file.type && !file.type.startsWith("image/")){notify("パッケージ画像は画像ファイルを選択してください");return;}
      // SafariのIndexedDBにFile/Blobを直接渡す経路を避け、Data URL文字列として保存する。
      // 既存のBlob形式の画像もimageUrl()で引き続き表示できる。
      g.cover=await fileToOptimizedDataUrl(file);
      g.primaryImageId="legacy-cover";
    }
    await saveGame(g);
    $("gameDialog").close();
    await refresh();
    notify(old?"変更を保存しました":"ゲームを登録しました");
  }catch(err){
    console.error("Save failed:",err);
    notify(`保存失敗：${err?.name||"Error"} / ${String(err?.message||"詳細不明").slice(0,70)}`);
  }finally{btn.disabled=false;}
}
$("gameForm").addEventListener("submit",handleSave);
$("deleteBtn").onclick=async()=>{const id=$("gameId").value;if(!id)return;if(confirm("このゲームをコレクションから削除しますか？")){await deleteGame(id);$("gameDialog").close();await refresh();notify("削除しました");}};
$("clearFiltersBtn").onclick=()=>{
  ["searchInput","platformFilter","statusFilter","publisherFilter","developerFilter","genreFilter","seriesFilter","groupFilter"].forEach(id=>$(id).value="");
  $("sortSelect").value="registered-desc";
  localStorage.setItem("gs-sort","registered-desc");
  render();
  $("filterDrawer").open=false;
};
["searchInput","platformFilter","statusFilter","publisherFilter","developerFilter","genreFilter","seriesFilter","groupFilter","sortSelect","columnsSelect"].forEach(id=>$(id).addEventListener(id==="searchInput"?"input":"change",()=>{if(id==="sortSelect")localStorage.setItem("gs-sort",$(id).value);if(id==="columnsSelect")localStorage.setItem("gs-cols",$(id).value);render();}));

$("bulkModeBtn").addEventListener("click",()=>{bulkMode=!bulkMode;if(!bulkMode)selectedIds.clear();render();});
$("bulkCancel").addEventListener("click",()=>{bulkMode=false;selectedIds.clear();$("bulkStatus").value="";$("bulkGroupMode").value="none";$("bulkGroupName").value="";render();});
$("bulkSelectVisible").addEventListener("click",()=>{filtered().forEach(game=>selectedIds.add(game.id));render();});
function saveManyGames(items){return new Promise((resolve,reject)=>{let transaction;try{transaction=db.transaction(STORE,"readwrite");const store=transaction.objectStore(STORE);items.forEach(item=>store.put(item));}catch(error){reject(error);return;}transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error||new Error("一括保存に失敗しました"));transaction.onabort=()=>reject(transaction.error||new Error("一括保存が中断されました"));});}
$("bulkApply").addEventListener("click",async()=>{
 const targets=games.filter(game=>selectedIds.has(game.id)),status=$("bulkStatus").value,groupMode=$("bulkGroupMode").value,groupName=$("bulkGroupName").value.trim();
 if(!targets.length){notify("ゲームを選択してください");return;}
 if(!status&&groupMode==="none"){notify("変更内容を指定してください");return;}
 if(groupMode!=="none"&&!groupName){notify("グループ名を入力してください");return;}
 if(!confirm(`${targets.length}本のゲームに一括変更を適用します。よろしいですか？`))return;
 try{
  const now=Date.now();
  const changed=targets.map(source=>{
   const game={...source,updatedAt:now};
   if(status){game.status=status;const manual=new Set(getProtectedFields(game));manual.add("status");game.manualFields=[...manual];}
   if(groupMode==="add")game.groups=[...new Set([...(game.groups||[]),groupName])];
   if(groupMode==="remove")game.groups=(game.groups||[]).filter(name=>name!==groupName);
   return game;
  });
  await saveManyGames(changed);selectedIds.clear();bulkMode=false;$("bulkStatus").value="";$("bulkGroupMode").value="none";$("bulkGroupName").value="";
  await refresh();notify(`${changed.length}本を一括更新しました`);
 }catch(error){console.error("Bulk update failed:",error);notify("一括更新に失敗しました");}
});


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


function restoreBackupImageValue(value){
  if(value && typeof value==="object" && typeof value.dataUrl==="string"){
    return value.dataUrl;
  }
  return value??null;
}
function normalizeRestoredGame(source){
  const game={...source};
  if(game.cover)game.cover=restoreBackupImageValue(game.cover);
  if(Array.isArray(game.images)){
    game.images=game.images.map(image=>{
      if(!image || typeof image!=="object")return image;
      return {...image,blob:restoreBackupImageValue(image.blob)};
    });
  }
  return game;
}
function writeImportedGames(imported){
  return new Promise((resolve,reject)=>{
    let transaction;
    try{
      transaction=db.transaction(STORE,"readwrite");
      const store=transaction.objectStore(STORE);
      imported.forEach(game=>store.put(game));
    }catch(error){reject(error);return;}
    transaction.oncomplete=resolve;
    transaction.onerror=()=>reject(transaction.error||new Error("復元トランザクションに失敗しました"));
    transaction.onabort=()=>reject(transaction.error||new Error("復元が中断されました"));
  });
}
async function importBackupFile(file){
  const text=await file.text();
  const payload=JSON.parse(text);
  if(!payload || payload.format!=="game-shelf-backup" || payload.formatVersion!==1 || !Array.isArray(payload.games)){
    throw new Error("Game Shelf形式のバックアップではありません");
  }
  if(payload.games.length===0)throw new Error("バックアップにゲームデータがありません");
  const ids=new Set();
  const imported=payload.games.map((item,index)=>{
    if(!item || typeof item!=="object" || typeof item.id!=="string" || !item.id.trim() || typeof item.title!=="string" || !item.title.trim()){
      throw new Error(`${index+1}件目のゲーム情報が不正です`);
    }
    if(ids.has(item.id))throw new Error("バックアップ内に重複したIDがあります");
    ids.add(item.id);
    return normalizeRestoredGame(item);
  });
  const existingIds=new Set(games.map(game=>game.id));
  const overwritten=imported.filter(game=>existingIds.has(game.id)).length;
  const added=imported.length-overwritten;
  const ok=confirm(
    `バックアップから${imported.length}本を読み込みます。\n\n`+
    `新規追加：${added}本\n同じIDの既存データを上書き：${overwritten}本\n\n`+
    `既存の別タイトルは削除されません。続行しますか？`
  );
  if(!ok)return;
  await writeImportedGames(imported);
  await refresh();
  notify(`復元しました（追加 ${added}本・上書き ${overwritten}本）`);
}
async function handleRestoreSelection(event){
  const input=event.target;
  const file=input.files?.[0];
  if(!file)return;
  try{
    await importBackupFile(file);
  }catch(error){
    console.error("Backup restore failed:",error);
    notify(`復元失敗：${String(error?.message||"ファイルを確認してください").slice(0,65)}`);
  }finally{
    input.value="";
    $("dataMenu").open=false;
  }
}

$("backupBtn").addEventListener("click",exportBackup);
$("restoreFile").addEventListener("change",handleRestoreSelection);
$("restoreBtn").addEventListener("click",()=>$("restoreFile").click());
$("backupBtn").addEventListener("click",()=>{$("dataMenu").open=false;});
$("statsBtn").addEventListener("click",openStats);
$("statsBack").addEventListener("click",closeStats);

// IGDB検索はCloudflare Workerを経由する。APIキー・Twitch秘密情報はPWAに置かない。
const API_PROXY_URL = ""; // Cloudflare Worker公開後に https://<worker> のURLを設定する
let apiSearchRequestId = 0;
let apiSearchResults = [];

function setApiSearchStatus(message, state=""){
  const el=$("apiSearchStatus");
  if(!el)return;
  el.textContent=message;
  el.dataset.state=state;
}
function normalizeIgdbPlatformNames(names){
  const text=(names||[]).join(" ").toLowerCase();
  const choices=[
    ["Nintendo Switch 2",/switch 2|nintendo switch 2/],
    ["Nintendo Switch",/nintendo switch|switch/],
    ["PS5",/playstation 5|playstation 5 pro|ps5/],
    ["PS4",/playstation 4|ps4/],
    ["Xbox Series X/S",/xbox series x|xbox series s/],
    ["Xbox One",/xbox one/]
  ];
  return choices.filter(([,pattern])=>pattern.test(text)).map(([name])=>name);
}
function formatApiReleaseDate(value){
  if(!value)return "";
  const d=new Date(value);
  if(Number.isNaN(d.getTime()))return "";
  return d.toISOString().slice(0,10);
}
function renderApiSearchResults(items){
  const root=$("apiSearchResults");
  if(!root)return;
  apiSearchResults=Array.isArray(items)?items:[];
  if(!apiSearchResults.length){
    root.innerHTML='<p class="api-search-empty">該当する候補がありませんでした。別の表記でも検索してください。</p>';
    return;
  }
  root.innerHTML=apiSearchResults.map((item,index)=>{
    const platforms=(item.platforms||[]).join("、")||"対応機種不明";
    const cover=item.coverUrl?`<img src="${esc(item.coverUrl)}" alt="" loading="lazy">`:'<div class="api-result-no-cover">NO IMAGE</div>';
    return `<button type="button" class="api-result" data-api-result="${index}">
      <span class="api-result-cover">${cover}</span>
      <span class="api-result-info"><strong>${esc(item.name||"タイトル不明")}</strong><small>${esc(item.releaseDate||"発売日不明")} ・ ${esc(platforms)}</small><small>${esc(item.publisher||"パブリッシャー不明")}</small></span>
      <span class="api-result-add">選択</span>
    </button>`;
  }).join("");
  root.querySelectorAll("[data-api-result]").forEach(button=>{
    button.addEventListener("click",()=>applyApiSearchResult(apiSearchResults[Number(button.dataset.apiResult)]));
  });
}
function applyApiSearchResult(item){
  if(!item)return;
  $("title").value=item.name||"";
  const platformOptions=[...$("platform").options].map(o=>o.value).filter(Boolean);
  const mapped=(item.platforms||[]).find(p=>platformOptions.includes(p));
  if(mapped)$("platform").value=mapped;
  $("releaseDate").value=item.releaseDate||"";
  $("publisher").value=item.publisher||"";
  $("developer").value=item.developer||"";
  $("genre").value=(item.genres||[]).join("、");
  $("series").value=item.franchise||"";
  $("description").value=item.summary||"";
  if(item.coverUrl){
    // URL画像は自動で外部取得・保存しない。画像欄に出典を示し、手動確認を促す。
    $("apiSearchStatus").textContent="候補情報を入力欄へ反映しました。画像は出典を確認してから手動で設定してください。";
  }else{
    $("apiSearchStatus").textContent="候補情報を入力欄へ反映しました。画像は取得できませんでした。";
  }
  $("apiSearchResults").innerHTML="";
  $("apiSearchQuery").value=item.name||"";
  $("title").focus();
}
async function runApiSearch(){
  const query=$("apiSearchQuery").value.trim();
  if(!query){setApiSearchStatus("ゲームタイトルを入力してください","error");return;}
  if(!API_PROXY_URL){
    setApiSearchStatus("API接続先が未設定です。Cloudflare Workerの準備後に検索できます。","warning");
    return;
  }
  const requestId=++apiSearchRequestId;
  const button=$("apiSearchBtn");
  button.disabled=true;
  setApiSearchStatus("検索しています…","loading");
  $("apiSearchResults").innerHTML="";
  try{
    const url=new URL("/api/search",API_PROXY_URL);
    url.searchParams.set("q",query);
    const response=await fetch(url.toString(),{headers:{Accept:"application/json"}});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.error||`APIエラー (${response.status})`);
    if(requestId!==apiSearchRequestId)return;
    renderApiSearchResults(payload.results||[]);
    setApiSearchStatus(`${(payload.results||[]).length}件の候補が見つかりました。内容を確認して選択してください。`,"success");
  }catch(error){
    if(requestId!==apiSearchRequestId)return;
    console.error("Game API search failed:",error);
    setApiSearchStatus(`検索に失敗しました：${String(error.message||"通信エラー").slice(0,100)}`,"error");
  }finally{
    if(requestId===apiSearchRequestId)button.disabled=false;
  }
}
$("apiSearchBtn").addEventListener("click",runApiSearch);
$("apiSearchQuery").addEventListener("keydown",event=>{
  if(event.key==="Enter"){event.preventDefault();runApiSearch();}
});

(async()=>{try{db=await openDB();$("sortSelect").value=localStorage.getItem("gs-sort")||"registered-desc";$("columnsSelect").value=localStorage.getItem("gs-cols")||"4";await refresh();if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(()=>{});}catch(e){console.error(e);notify("データベースを初期化できませんでした");}})();
