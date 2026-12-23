'use strict';
// Step 04: template design studio. Shares state with app.js through the global scope
// (templateDraft, templateMode, gridSelection, templateEditing, templateDirty, rows, templates).

const MM_PX=96/25.4, PT_MM=25.4/72;
const ZOOM_STEPS=[25,50,75,100,125,150,200,300,400,600,800];
const fieldPrefixes={name:'',sku:'SKU: ',price_krw:'',spec:'규격: ',origin:'원산지: ',age:'연령: ',kc:'KC: ',caution:'주의: ',label_copy:'',static:''};
let studioZoom='fit', studioMmPx=4, freeSelection=null, studioFieldNames=false, draggedField=null, studioResize=null;
let studioHistory={past:[],future:[]}, previewTimer=null, previewSeq=0, studioObserver=null;
let openingPreviewPdf=false;
const studioPreview={open:false,view:'label',sample:0,image:'',warnings:[],mode:'',columns:0,lines:0,loading:false,error:'',key:''};

const iconPaths={
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo:'<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  minus:'<path d="M5 12h14"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  fit:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  external:'<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  rowAdd:'<rect x="3" y="3" width="18" height="10" rx="1.5"/><path d="M12 16v6M9 19h6"/>',
  colAdd:'<rect x="2" y="3" width="10" height="18" rx="1.5"/><path d="M16 12h6M19 9v6"/>',
  rowRemove:'<rect x="3" y="3" width="18" height="10" rx="1.5"/><path d="M9 19h6"/>',
  colRemove:'<rect x="2" y="3" width="10" height="18" rx="1.5"/><path d="M16 12h6"/>',
  merge:'<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M6 12h4M8.5 10 10 12l-1.5 2M18 12h-4M15.5 10 14 12l1.5 2"/>',
  split:'<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M12 5v14"/>',
  stack:'<rect x="4" y="3" width="16" height="5" rx="1"/><rect x="4" y="10" width="16" height="5" rx="1"/><path d="M4 20h16"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  addBlock:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8M8 12h8"/>',
  braces:'<path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1"/>',
  grid:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  free:'<rect x="3" y="4" width="11" height="6" rx="1"/><rect x="8" y="14" width="13" height="6" rx="1"/>',
  alignLeft:'<path d="M4 6h16M4 12h10M4 18h13"/>',
  alignCenter:'<path d="M4 6h16M7 12h10M5.5 18h13"/>',
  alignRight:'<path d="M4 6h16M10 12h10M7 18h13"/>',
  grip:'<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>',
  up:'<path d="M12 19V5M6 11l6-6 6 6"/>',
  down:'<path d="M12 5v14M6 13l6 6 6-6"/>',
  arrowRight:'<path d="M5 12h14M13 6l6 6-6 6"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  search:'<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  eraser:'<path d="m7 20-4-4 10-10 7 7-7 7z"/><path d="M7 20h13M9.5 9.5l7 7"/>',
  save:'<path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  upload:'<path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>'
};
const icon=name=>`<svg class="svg-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${iconPaths[name]}</svg>`;
const round1=n=>Math.round(n*10)/10;
const num=(value,fallback)=>{const n=Number(value);return Number.isFinite(n)&&n>0?n:fallback;};
const fieldName=key=>key==='empty'?'빈 셀':templateFieldNames[key]||key;

function studioSampleRow(){
  return rows[studioPreview.sample]||Object.fromEntries(Object.entries(templateFieldNames).filter(([key])=>key!=='static').map(([key,label])=>[key,`{${label}}`]));
}
function slotSampleValue(slot){
  if(slot.key==='static')return slot.text;
  if(studioFieldNames)return `{${fieldName(slot.key)}}`;
  const sample=studioSampleRow(),value=String(sample[slot.key]??'');
  if(slot.key==='price_krw'&&integer(value))return Number(value).toLocaleString()+'원';
  return value||`{${fieldName(slot.key)}}`;
}
function applyFieldKey(slot,key){
  const old=slot.key;
  slot.key=key;
  if(key==='empty'){Object.assign(slot,{label:'',text:''});if('font_size' in slot)slot.font_size=null;return;}
  if(!slot.label||slot.label===fieldPrefixes[old])slot.label=fieldPrefixes[key]??'';
  if(key==='static'&&!slot.text)slot.text='고정 문구';
}
function sheetCapacity(w,h){
  const columns=Math.floor((190+3)/(w+3)),lines=Math.floor((277+3)/(h+3));
  return {columns:Math.max(0,columns),lines:Math.max(0,lines)};
}
function draftLayout(){
  return {width:Number(templateDraft.width),height:Number(templateDraft.height),font_size:Number(templateDraft.font_size),
    ...(templateMode==='grid'?{grid:templateDraft.grid}:{elements:templateDraft.elements.map(e=>({...e,x:Number(e.x),y:Number(e.y),width:Number(e.width),height:Number(e.height)}))})};
}
// Indices of free blocks that overlap another block or leave the label. The server rejects these on save.
function freeConflicts(){
  const w=Number(templateDraft.width),h=Number(templateDraft.height),list=templateDraft.elements.map(e=>[Number(e.x),Number(e.y),Number(e.width),Number(e.height)]),bad=new Set();
  list.forEach(([x,y,ew,eh],i)=>{
    if(![x,y,ew,eh].every(Number.isFinite)||x<0||y<0||ew<=0||eh<=0||x+ew>w+0.001||y+eh>h+0.001)bad.add(i);
    list.forEach(([bx,by,bw,bh],j)=>{if(j>i&&x<bx+bw-0.001&&bx<x+ew-0.001&&y<by+bh-0.001&&by<y+eh-0.001){bad.add(i);bad.add(j);}});
  });
  return bad;
}
function fitsFree(i,box){
  const w=Number(templateDraft.width),h=Number(templateDraft.height);
  if(box.width<1||box.height<1||box.x<-0.001||box.y<-0.001||box.x+box.width>w+0.001||box.y+box.height>h+0.001)return false;
  return templateDraft.elements.every((e,j)=>j===i||!(box.x<Number(e.x)+Number(e.width)-0.001&&Number(e.x)<box.x+box.width-0.001&&box.y<Number(e.y)+Number(e.height)-0.001&&Number(e.y)<box.y+box.height-0.001));
}
const previewIssue=(kind,i)=>studioPreview.mode===templateMode&&studioPreview.warnings.some(w=>w.kind===kind&&w.index===i);

/* ---------- view ---------- */
function studioView(){
  if(importState.open)return importView();
  return `<div class="studio" data-mode="${templateMode}"><form id="template-form" class="studio-form" autocomplete="off" novalidate>
    ${studioBar()}
    <div class="studio-body">
      <aside class="studio-left" aria-label="템플릿과 항목">${studioLibrary()}<div id="studio-palette">${studioPalette()}</div>${templateMode==='free'?`<div id="studio-layers">${studioLayers()}</div>`:''}</aside>
      <section class="studio-center" aria-label="라벨 캔버스">
        ${message?`<div class="studio-notice" role="status">${esc(message)}</div>`:''}
        ${studioToolbar()}
        <div class="studio-pasteboard" id="studio-pasteboard">${studioArtboard()}</div>
        ${studioTip()}
      </section>
      <aside class="studio-right" aria-label="속성 및 PDF 미리보기">
        ${studioInspector()}
        ${studioPreviewDock()}
      </aside>
    </div>
  </form></div>`;
}
function studioState(){return templateEditing?(templateDirty?'저장하지 않은 변경':'저장됨'):'새 템플릿';}
function studioBar(){
  const d=templateDraft;
  return `<header class="studio-bar">
    <div class="studio-heading"><h2 tabindex="-1" class="with-icon i-template">템플릿 디자인</h2><span class="studio-state ${templateDirty?'dirty':''}" id="studio-state">${studioState()}</span></div>
    <div class="studio-identity">
      <label class="sr-only" for="tpl-vendor">업체명</label><input id="tpl-vendor" name="vendor" maxlength="100" required placeholder="업체명" value="${esc(d.vendor)}">
      <span aria-hidden="true">/</span>
      <label class="sr-only" for="tpl-name">템플릿 이름</label><input id="tpl-name" name="name" maxlength="100" required placeholder="템플릿 이름" value="${esc(d.name)}">
    </div>
    <div class="segmented" role="radiogroup" aria-label="구성 방식">
      <label><input type="radio" name="template_mode" value="grid" ${templateMode==='grid'?'checked':''}>${icon('grid')}격자형</label>
      <label><input type="radio" name="template_mode" value="free" ${templateMode==='free'?'checked':''}>${icon('free')}자유 배치형</label>
    </div>
    <div class="studio-bar-actions">
      <div class="icon-group" role="group" aria-label="편집 기록">
        <button type="button" class="icon-btn" id="studio-undo" aria-label="되돌리기" title="되돌리기 (Ctrl+Z)">${icon('undo')}<span>되돌리기</span></button>
        <button type="button" class="icon-btn" id="studio-redo" aria-label="다시 실행" title="다시 실행 (Ctrl+Shift+Z)">${icon('redo')}</button>
      </div>
      <div class="template-save"><button type="submit" class="btn primary" title="저장 (Ctrl+S)">${icon('save')}${templateEditing?'구성 저장':'템플릿 저장'}</button></div>
      <button type="button" class="btn" data-go="3" ${rows.length?'':'disabled'}>라벨 인쇄${icon('arrowRight')}</button>
    </div>
  </header>`;
}
let libraryOpen=true;
function studioLibrary(){
  return `<section class="studio-section studio-library">
    <div class="studio-section-head"><h3><button type="button" id="library-toggle" aria-controls="library-content" aria-expanded="${libraryOpen}">템플릿</button></h3><button type="button" class="btn-mini" id="new-template">${icon('plus')}새 템플릿</button></div>
    <div id="library-content" ${libraryOpen?"":"hidden"}>
    <button type="button" class="import-entry" id="open-import">${icon('upload')}<span><b>디자인 가져오기</b><small>PDF 또는 AI 파일에서 불러오기</small></span></button>
    <label class="studio-search">${icon('search')}<span class="sr-only">업체 또는 템플릿 검색</span><input id="template-search" type="search" placeholder="업체 또는 템플릿 검색" value="${esc(templateSearch)}"></label>
    <div class="template-items">${templates.map(t=>`<div data-title="${esc(t.vendor+' '+t.name)}" class="${templateEditing?.id===t.id?'current':''}">
      <button type="button" class="template-item-main" data-edit-template="${t.id}" aria-current="${templateEditing?.id===t.id}" title="${esc(t.vendor)} / ${esc(t.name)} 편집">
        <span class="template-item-text">
          <span class="template-vendor">${esc(t.vendor)}</span>
          <strong class="template-name">${esc(t.name)}</strong>
        </span>
      </button>
      <small class="template-size">${t.layout.width} × ${t.layout.height} mm / ${t.layout.font_size}pt</small>
      <button type="button" class="icon-btn" data-copy-template="${t.id}" aria-label="${esc(t.vendor)} / ${esc(t.name)} 복제" title="복제">${icon('copy')}</button>
      <button type="button" class="row-link" data-share-template="${t.id}">공유</button>
      <button type="button" class="icon-btn" data-delete-template="${t.id}" aria-label="${esc(t.vendor)} / ${esc(t.name)} 삭제" title="삭제">${icon('trash')}</button>
    </div>`).join('')}<p id="no-template" class="template-empty">${templates.length?'검색 결과가 없습니다.':'아직 저장된 템플릿이 없습니다. 상단에 업체명과 템플릿 이름을 입력해 저장하세요.'}</p></div>
    </div>
  </section>`;
}
function studioPalette(){
  const grid=templateMode==='grid';
  const used=new Set((grid?templateDraft.grid.cells:templateDraft.elements).map(slot=>slot.key));
  const missing=Object.keys(templateFieldNames).filter(k=>k!=='static'&&k!=='kc'&&k!=='label_copy'&&!used.has(k));
  const entries=[...Object.entries(templateFieldNames),...(grid?[['empty','셀 비우기']]:[])];
  return `<section class="studio-section">
    <div class="studio-section-head"><h3 class="with-icon i-table">항목</h3></div>
    <p class="studio-hint">${grid?'셀을 선택하고 항목을 누르거나 셀로 끌어 놓으세요.':'항목을 눌러 추가하거나 원하는 위치로 끌어 놓으세요.'}</p>
    <div class="field-palette">${entries.map(([key,name])=>`<button type="button" class="field-chip ${used.has(key)&&key!=='empty'?'used':''} ${key==='empty'?'empty':''}" data-palette="${key}" draggable="true" ${!grid&&templateDraft.elements.length>=20?'disabled':''} title="${grid?(key==='empty'?'선택한 셀 비우기':`선택한 셀을 ${name}(으)로 지정`):`${name} 블록 추가`}"><span>${name}</span>${key==='empty'?icon('eraser'):used.has(key)?`<span class="sr-only">배치됨</span>${icon('check')}`:''}</button>`).join('')}</div>
    ${missing.length?`<p class="palette-missing">${icon('warn')}<span>라벨에 없는 항목: ${missing.map(k=>templateFieldNames[k]).join(', ')}</span></p>`:`<p class="palette-complete">${icon('check')}<span>모든 상품 항목이 들어 있습니다.</span></p>`}
    ${used.has("kc")?'':'<p class="studio-hint">KC 대상 상품에 쓰려면 KC 번호 항목이 필요합니다.</p>'}
  </section>`;
}
function studioLayers(){
  const list=templateDraft.elements,conflicts=freeConflicts();
  return `<section class="studio-section">
    <div class="studio-section-head"><h3>블록 순서 <span>${list.length}/20</span></h3></div>
    <ol class="layer-list">${list.map((el,i)=>`<li data-block-row="${i}" class="${freeSelection===i?'selected':''} ${conflicts.has(i)?'conflict':''}">
      <button type="button" class="block-handle" draggable="true" data-drag-block="${i}" aria-label="${i+1}번째 항목 끌어서 순서 변경" title="끌어서 순서 변경">${icon('grip')}</button>
      <button type="button" class="layer-name" data-select-element="${i}" aria-pressed="${freeSelection===i}"><b>${esc(fieldName(el.key))}</b><small>${esc(el.label+slotSampleValue(el))}</small></button>
      <span class="layer-order"><button type="button" class="icon-btn" data-move-block="${i}" data-direction="-1" aria-label="${i+1}번째 항목 위로 이동" ${i===0?'disabled':''}>${icon('up')}</button><button type="button" class="icon-btn" data-move-block="${i}" data-direction="1" aria-label="${i+1}번째 항목 아래로 이동" ${i===list.length-1?'disabled':''}>${icon('down')}</button></span>
    </li>`).join('')}</ol>
  </section>`;
}
function tool(attrs,name,text,title=text,disabled=false){
  return `<button type="button" class="tool" ${attrs} aria-label="${title}" title="${title}" ${disabled?'disabled':''}>${icon(name)}<span>${text}</span></button>`;
}
function studioToolbar(){
  const grid=templateDraft.grid,cell=gridSelection.length===1?grid.cells[gridSelection[0]]:null,n=templateDraft.elements.length;
  const tools=templateMode==='grid'
    ?`<div class="grid-toolbar" role="toolbar" aria-label="격자 편집">${tool('data-grid-add="rows"','rowAdd','행 추가','아래에 행 추가')}${tool('data-grid-add="cols"','colAdd','열 추가','오른쪽에 열 추가')}${tool('data-grid-remove="rows"','rowRemove','행 삭제','마지막 행 삭제')}${tool('data-grid-remove="cols"','colRemove','열 삭제','마지막 열 삭제')}<span class="tool-sep" aria-hidden="true"></span>${tool('id="grid-merge"','merge','병합','선택 셀 병합',gridSelection.length<2)}${tool('id="grid-split"','split','분할','셀 분할',!cell||(cell.row_span===1&&cell.col_span===1))}</div>`
    :`<div class="free-toolbar" role="toolbar" aria-label="블록 편집">${tool('id="add-element"','addBlock','문구 추가','고정 문구 블록 추가',n>=20)}${tool('id="stack-elements"','stack','세로 정렬','블록을 위에서부터 빈틈없이 정렬')}${previousBlocks?tool('id="undo-arrange"','undo','정렬 되돌리기'):''}<span class="tool-sep" aria-hidden="true"></span>${tool(`data-remove-element="${freeSelection??-1}"`,'trash','삭제','선택한 블록 삭제',freeSelection===null||n<=1)}</div>`;
  return `<div class="studio-toolbar">${tools}
    <div class="view-tools" role="group" aria-label="보기">
      <button type="button" class="tool ${studioFieldNames?'active':''}" id="toggle-field-names" aria-pressed="${studioFieldNames}" aria-label="항목 이름 표시" title="예시 값 대신 항목 이름 표시">${icon('braces')}<span>항목 이름</span></button>
      <span class="tool-sep" aria-hidden="true"></span>
      <button type="button" class="icon-btn" data-zoom="out" aria-label="축소" title="축소 (Ctrl+휠)">${icon('minus')}</button>
      <output id="zoom-value" aria-live="polite">${Math.round(studioMmPx/MM_PX*100)}%</output>
      <button type="button" class="icon-btn" data-zoom="in" aria-label="확대" title="확대 (Ctrl+휠)">${icon('plus')}</button>
      <button type="button" class="tool ${studioZoom==='fit'?'active':''}" data-zoom="fit" aria-pressed="${studioZoom==='fit'}" aria-label="화면에 맞춤" title="화면에 맞춤">${icon('fit')}<span>맞춤</span></button>
    </div>
  </div>`;
}
function rulerTicks(length){
  let html='';
  for(let n=0;n<=Math.floor(length);n+=5)html+=`<span class="tick ${n%10?'':'major'}" style="--at:${n}">${n%10?'':`<i>${n}</i>`}</span>`;
  return html;
}
function studioArtboard(){
  const d=templateDraft,w=num(d.width,90),h=num(d.height,52),grid=templateMode==='grid';
  return `<div class="artboard" id="artboard" style="--w:${w};--h:${h};--pt:${num(d.font_size,9)};--mm:${studioMmPx}">
    <div class="ruler-corner" aria-hidden="true">mm</div>
    <div class="ruler ruler-x" aria-hidden="true">${rulerTicks(w)}</div>
    <div class="ruler ruler-y" aria-hidden="true">${rulerTicks(h)}</div>
    <div class="label-stage">${grid?gridCanvas():freeCanvas()}</div>
  </div>`;
}
function gridCellHtml(c,i){
  const justify=c.align==='center'?'center':c.align==='right'?'flex-end':'flex-start';
  return `<button type="button" class="grid-cell ${c.key==='empty'?'empty-cell':''} ${gridSelection.includes(i)?'selected':''} ${previewIssue('cell',i)?'overflow':''}" data-grid-cell="${i}" aria-pressed="${gridSelection.includes(i)}" aria-label="${c.row+1}행 ${c.col+1}열 ${esc(fieldName(c.key))}" style="grid-row:${c.row+1} / span ${c.row_span};grid-column:${c.col+1} / span ${c.col_span};text-align:${c.align};justify-content:${justify};${c.font_size?`--cell-pt:${c.font_size}`:''}"><span class="cell-text">${esc(gridCellText(c))}</span></button>`;
}
function gridCanvas(){
  const grid=templateDraft.grid;
  return `<div class="grid-preview" style="grid-template-columns:${grid.cols.map(n=>'minmax(0,'+n+'fr)').join(' ')};grid-template-rows:${grid.rows.map(n=>'minmax(0,'+n+'fr)').join(' ')}">${grid.cells.map(gridCellHtml).join('')}${gridBoundaryHandles(grid)}</div>`;
}
function freeCanvas(){
  const w=num(templateDraft.width,90),h=num(templateDraft.height,52),conflicts=freeConflicts();
  return `<div class="template-canvas" id="tpl-canvas">${templateDraft.elements.map((item,i)=>{
    const selected=freeSelection===i;
    return `<button type="button" class="template-element ${selected?'selected':''} ${conflicts.has(i)?'conflict':''} ${previewIssue('element',i)?'overflow':''}" data-drag-element="${i}" aria-pressed="${selected}" aria-label="${esc(fieldName(item.key))} 블록, 왼쪽 ${esc(item.x)} 위 ${esc(item.y)} mm" title="끌어서 이동, 방향키로 1mm씩 이동" style="left:${Number(item.x)/w*100}%;top:${Number(item.y)/h*100}%;width:${Number(item.width)/w*100}%;height:${Number(item.height)/h*100}%;text-align:${esc(item.align)}"><span class="el-text">${esc(item.label+slotSampleValue(item))}</span>${selected?'<span class="resize-handle e" data-resize="e" aria-hidden="true"></span><span class="resize-handle s" data-resize="s" aria-hidden="true"></span><span class="resize-handle se" data-resize="se" aria-hidden="true"></span>':''}</button>`;
  }).join('')}<span class="snap-guide x" hidden></span><span class="snap-guide y" hidden></span></div>`;
}
const dismissedTips=new Set();
function dismissStudioTip(){
  if(!document.querySelector('.studio-tip'))return;
  dismissedTips.add(templateMode);
  document.querySelector('.studio-tip')?.remove();
  try{localStorage.setItem('studio-tip-'+templateMode,'seen');}catch{}
}
function studioTip(){
  if(dismissedTips.has(templateMode))return '';
  try{if(localStorage.getItem('studio-tip-'+templateMode))return '';}catch{}
  const tip=templateMode==='grid'
    ?'<span><kbd>Shift</kbd>를 누른 채 다른 셀을 클릭하면 범위가 선택됩니다.</span>'
    :'<span>블록을 선택하고 <kbd>방향키</kbd>로 1mm씩 옮겨 보세요.</span>';
  return `<div class="studio-tip">${tip}<button type="button" id="dismiss-tip">닫기</button></div>`;
}
function studioPreviewDock(){
  const sample=rows.length?rows.map((r,i)=>`<option value="${i}" ${studioPreview.sample===i?'selected':''}>${esc(r.name||r.sku||'상품 '+(i+1))}</option>`).join(''):'<option value="0">항목 이름</option>';
  return `<details class="studio-preview" aria-label="PDF 미리보기" ${studioPreview.open?'open':''}>
    <summary>PDF 미리보기 <span class="preview-state" id="preview-state" role="status">${previewStateText()}</span></summary>
    <div class="preview-head">
      <div class="segmented small" role="radiogroup" aria-label="미리보기 범위">
        <label><input type="radio" name="preview_view" value="label" ${studioPreview.view==='label'?'checked':''}>라벨 1장</label>
        <label><input type="radio" name="preview_view" value="sheet" ${studioPreview.view==='sheet'?'checked':''}>A4 배치</label>
      </div>
      <button type="button" class="icon-btn" id="preview-refresh" aria-label="미리보기 새로 고침" title="새로 고침">${icon('refresh')}</button>
      <button type="button" class="icon-btn" id="preview-open" ${openingPreviewPdf?'disabled':''} aria-label="PDF 새 창에서 열기" title="PDF 새 창에서 열기">${icon('external')}</button>
    </div>
    <label class="preview-sample"><span>미리보기 상품</span><select id="preview-sample">${sample}</select></label>
    <div class="preview-body" id="preview-body">${previewBody()}</div>
  </details>`;
}
function previewStateText(){
  if(studioPreview.loading)return '갱신 중';
  if(studioPreview.error)return '확인 필요';
  if(studioPreview.warnings.length)return `확인할 항목 ${studioPreview.warnings.length}건`;
  return studioPreview.image?'글자 넘침 없음':'';
}
function previewBody(){
  const p=studioPreview;
  const sheet=p.image?`<img src="${p.image}" alt="${p.view==='label'?'라벨 한 장':'A4 한 장'} PDF 렌더링">`:`<div class="preview-placeholder">${p.loading?'PDF를 그리고 있습니다.':'구성을 바꾸면 실제 PDF로 다시 그립니다.'}</div>`;
  const notes=p.error?`<p class="preview-error">${icon('warn')}<span>${esc(p.error)}</span></p>`
    :p.warnings.length?`<ul class="preview-warnings">${p.warnings.map(w=>`<li>${w.index!==null&&w.kind!=='layout'?`<button type="button" class="row-link" data-preview-target="${w.kind}:${w.index}">${icon('warn')}<span>${esc(w.message)}</span></button>`:`<span class="preview-issue">${icon('warn')}<span>${esc(w.message)}</span></span>`}</li>`).join('')}</ul>`
    :'';
  return `<div class="preview-sheet ${p.view} ${p.loading?'loading':''} ${p.error&&p.image?'stale':''}">${sheet}</div>
    ${notes?`<div class="preview-notes">${notes}</div>`:''}`;
}
function numField(id,name,title,unit,value,min,max){
  return `<label class="num-field" for="${id}"><span>${title}</span><input id="${id}" name="${name}" type="number" min="${min}" max="${max}" step="0.1" required value="${esc(value)}"><em>${unit}</em></label>`;
}
function alignControl(attr,value,group,disabled=false){
  return `<div class="segmented icons" role="radiogroup" aria-label="정렬">${[['left','alignLeft','왼쪽'],['center','alignCenter','가운데'],['right','alignRight','오른쪽']].map(([v,ic,title])=>`<label title="${title} 정렬"><input type="radio" name="${group}" value="${v}" ${attr} ${value===v?'checked':''} ${disabled?'disabled':''}>${icon(ic)}<span class="sr-only">${title}</span></label>`).join('')}</div>`;
}
function gridDimensions(grid,cell){
  function dimensions(axis,start,span){
    const sizes=grid[axis],title=axis==='cols'?'열 너비':'행 높이';
    return sizes.slice(start,start+span).map((size,n)=>{
      const i=start+n;
      return `<label class="num-field"><span>${span>1?i+1:''}${title}</span><input type="number" min="${GRID_MIN_MM}" step="0.1" value="${size.toFixed(1)}" data-grid-axis="${axis}" data-grid-axis-index="${i}" ${sizes.length===1?'disabled':''}><em>mm</em></label>`;
    }).join('');
  }
  return `<div class="inspector-grid two">${dimensions('cols',cell.col,cell.col_span)}${dimensions('rows',cell.row,cell.row_span)}</div>`;
}
let studioClipboard=null;
function studioInspector(){
  const d=templateDraft,w=num(d.width,90),h=num(d.height,52),{columns,lines}=sheetCapacity(w,h),grid=templateMode==='grid';
  const size=`<section class="inspector-section"><h3 class="with-icon i-dimensions">라벨 규격</h3>
    <div class="inspector-grid three">${numField('tpl-width','width','가로','mm',grid?w.toFixed(1):d.width,0.1,190)}${numField('tpl-height','height','세로','mm',grid?h.toFixed(1):d.height,0.1,130)}${numField('tpl-font_size','font_size','전체 글자','pt',d.font_size,1,18)}</div>
    <p id="sheet-capacity" class="inspector-note">A4 한 장에 ${columns*lines}장</p></section>`;
  const canCopy=grid?gridSelection.length===1:freeSelection!==null;
  const canClear=grid&&d.grid.cells.some((cell,i)=>gridSelection.includes(i)&&cell.key!=='empty');
  const canPaste=studioClipboard?.mode===templateMode;
  return size+`<section class="inspector-section" id="inspector-selection">
    ${grid?gridInspector():freeInspector()}
    <div class="ins-actions inspector-edit-actions">
      ${grid?`<button type="button" class="btn" data-clear-cells ${canClear?'':'disabled'}>${icon('eraser')}비우기</button>`:''}
      <button type="button" class="btn" id="copy-item" aria-keyshortcuts="Control+c Meta+c" title="복사 (Ctrl+C)" ${canCopy?'':'disabled'}>${icon('copy')}복사</button>
      <button type="button" class="btn" id="paste-item" aria-keyshortcuts="Control+v Meta+v" title="붙여넣기 (Ctrl+V)" ${canPaste?'':'disabled'}>붙여넣기</button>
    </div>
  </section>`;
}
function gridInspector(){
  const grid=templateDraft.grid,font=templateDraft.font_size;
  if(gridSelection.length>1){
    const cells=gridSelection.map(i=>grid.cells[i]).filter(Boolean),same=key=>cells.every(c=>c[key]===cells[0][key])?cells[0][key]:null;
    return `<div class="inspector-title"><h3>${cells.length}개 셀 선택</h3></div>
      <button type="button" class="btn wide-btn" data-grid-merge>${icon('merge')}선택 셀 병합</button>
      <div class="ins-row"><span>정렬</span>${alignControl('data-grid-multi="align"',same('align'),'multi-align')}</div>
      <label class="num-field" for="multi-font"><span>글자 크기</span><input id="multi-font" type="number" min="1" max="18" step="0.1" data-grid-multi="font_size" placeholder="기본 ${esc(font)}" value="${same('font_size')??''}"><em>pt</em></label>
      <p class="inspector-note">빈 셀은 바꾸지 않습니다. 병합하려면 빈틈없는 사각형으로 선택하세요.</p>`;
  }
  const cell=grid.cells[gridSelection[0]];
  if(!cell)return '<div class="inspector-title"><h3 class="with-icon i-adjustments-horizontal">셀 설정</h3></div><p class="inspector-note">캔버스에서 셀을 선택하세요.</p>';
  const empty=cell.key==='empty';
  const merged=cell.row_span>1||cell.col_span>1;
  return `<div class="inspector-title"><h3 class="with-icon i-adjustments-horizontal">셀 속성</h3><span>${cell.row+1}행 ${cell.col+1}열${merged?' 병합됨':''}</span></div>
    ${gridDimensions(grid,cell)}
    <div class="inspector-content"><label class="ins-field">표시 항목<select data-grid-field="key"><option value="empty" ${empty?'selected':''}>빈 셀</option>${Object.entries(templateFieldNames).map(([key,name])=>`<option value="${key}" ${cell.key===key?'selected':''}>${name}</option>`).join('')}</select></label>
    <label class="ins-field">앞 문구<input data-grid-field="label" value="${esc(cell.label)}" maxlength="80" placeholder="예: 원산지: " ${empty?'disabled':''}></label>
    ${cell.key==='static'?`<label class="ins-field">고정 문구<input data-grid-field="text" value="${esc(cell.text)}" maxlength="200"></label>`:''}
    <div class="ins-row"><span>정렬</span>${alignControl('data-grid-field="align"',cell.align,'cell-align',empty)}</div>
    <label class="num-field" for="cell-font"><span>글자 크기</span><input id="cell-font" type="number" min="1" max="18" step="0.1" placeholder="기본 ${esc(templateDraft.font_size)}" value="${cell.font_size??''}" data-grid-field="font_size" ${empty?'disabled':''}><em>pt</em></label>
    </div>
    ${merged?`<div class="ins-actions"><button type="button" class="btn" data-grid-split>${icon('split')}병합 해제</button></div>`:''}`;
}
function freeInspector(){
  const i=freeSelection,el=templateDraft.elements[i];
  if(!el)return `<div class="inspector-title"><h3 class="with-icon i-adjustments-horizontal">블록 설정</h3></div><p class="inspector-note">캔버스나 블록 순서에서 블록을 선택하세요. 블록 ${templateDraft.elements.length}개가 있습니다.</p>`;
  const conflict=freeConflicts().has(i);
  return `<div class="inspector-title"><h3 class="with-icon i-adjustments-horizontal">블록 속성</h3></div>
    <p class="ins-warning" id="free-conflict" ${conflict?'':'hidden'}>${icon('warn')}<span>다른 블록과 겹치거나 라벨 밖에 있어 저장할 수 없습니다.</span></p>
    <div class="inspector-grid two">${[['x','왼쪽'],['y','위쪽'],['width','너비'],['height','높이']].map(([key,title])=>`<label class="num-field" for="el-${key}"><span>${title}</span><input id="el-${key}" type="number" min="${key==='width'||key==='height'?'0.1':'0'}" max="190" step="0.1" required data-element="${key}" data-element-index="${i}" value="${esc(el[key])}"><em>mm</em></label>`).join('')}</div>
    <label class="ins-field">표시 항목<select data-element="key" data-element-index="${i}">${Object.entries(templateFieldNames).map(([key,name])=>`<option value="${key}" ${el.key===key?'selected':''}>${name}</option>`).join('')}</select></label>
    <label class="ins-field">앞 문구<input data-element="label" data-element-index="${i}" value="${esc(el.label)}" maxlength="80" placeholder="예: 원산지: "></label>
    <label class="ins-field">고정 문구<input id="el-text" data-element="text" data-element-index="${i}" value="${esc(el.text)}" maxlength="200" ${el.key==='static'?'':'disabled'}></label>
    <div class="ins-row"><span>정렬</span>${alignControl(`data-element="align" data-element-index="${i}"`,el.align,'el-align')}</div>
    <div class="ins-actions"><button type="button" class="btn danger" data-remove-element="${i}" ${templateDraft.elements.length<=1?'disabled':''}>${icon('trash')}블록 삭제</button></div>`;
}

/* ---------- partial updates ---------- */
function studioScrollState(){
  const pb=document.querySelector('#studio-pasteboard');
  return pb?{
    left:document.querySelector('.studio-left').scrollTop,
    list:document.querySelector('.template-items').scrollTop,
    right:document.querySelector('.studio-right').scrollTop,
    x:pb.scrollLeft,y:pb.scrollTop,pageY:window.scrollY
  }:null;
}
function studioMounted(keep){
  if(importState.open)return;
  const preview=document.querySelector('.studio-preview');
  preview.addEventListener('toggle',()=>{studioPreview.open=preview.open;});
  applyZoom();
  if(keep){
    document.querySelector('.template-items').scrollTop=keep.list;
    document.querySelector('.studio-left').scrollTop=keep.left;
    if(window.scrollY!==keep.pageY)window.scrollTo({top:keep.pageY,behavior:'instant'});
    document.querySelector('.studio-right').scrollTop=keep.right;
    const pb=document.querySelector('#studio-pasteboard');pb.scrollLeft=keep.x;pb.scrollTop=keep.y;
  }
  const pb=document.querySelector('#studio-pasteboard');
  studioObserver?.disconnect();
  studioObserver=new ResizeObserver(()=>{if(studioZoom==='fit')applyZoom();});
  studioObserver.observe(pb);
  checkpoint();
  schedulePreview(studioPreview.image?450:0);
}
function fitMm(){
  const pb=document.querySelector('#studio-pasteboard');
  if(!pb||!pb.clientWidth)return studioMmPx;
  const w=num(templateDraft.width,90),h=num(templateDraft.height,52);
  const padding=parseFloat(getComputedStyle(pb).paddingLeft)*2;
  const x=(pb.clientWidth-padding-22)/w,y=(pb.clientHeight-padding-22)/h;
  return Math.max(1.2,Math.min(24,x,y));
}
function applyZoom(){
  const board=document.querySelector('#artboard');
  if(!board)return;
  studioMmPx=studioZoom==='fit'?fitMm():studioZoom;
  board.style.setProperty('--mm',studioMmPx);
  board.classList.toggle('dense',studioMmPx<4.5);
  const out=document.querySelector('#zoom-value');
  if(out)out.textContent=Math.round(studioMmPx/MM_PX*100)+'%';
}
function setZoom(next){
  const pb=document.querySelector('#studio-pasteboard');
  const cx=pb?(pb.scrollLeft+pb.clientWidth/2)/Math.max(1,pb.scrollWidth):0.5,cy=pb?(pb.scrollTop+pb.clientHeight/2)/Math.max(1,pb.scrollHeight):0.5;
  studioZoom=next;applyZoom();
  document.querySelectorAll('[data-zoom="fit"]').forEach(b=>{b.classList.toggle('active',next==='fit');b.setAttribute('aria-pressed',String(next==='fit'));});
  if(pb){pb.scrollLeft=cx*pb.scrollWidth-pb.clientWidth/2;pb.scrollTop=cy*pb.scrollHeight-pb.clientHeight/2;}
}
function zoomStep(direction){
  const pct=studioMmPx/MM_PX*100;
  const next=direction>0?ZOOM_STEPS.find(z=>z>pct+1)??ZOOM_STEPS.at(-1):[...ZOOM_STEPS].reverse().find(z=>z<pct-1)??ZOOM_STEPS[0];
  setZoom(next/100*MM_PX);
}
function markDirty(){
  templateDirty=true;
  const state=document.querySelector('#studio-state');
  if(state){state.textContent=studioState();state.classList.add('dirty');}
}
// Redraw the canvas and side lists without touching the inspector, so typing keeps focus.
function updateCapacity(){
  const {columns,lines}=sheetCapacity(num(templateDraft.width,90),num(templateDraft.height,52));
  document.querySelector('#sheet-capacity').textContent=`A4 한 장에 ${columns*lines}장`;
}
function studioSyncCanvas(){
  const pb=document.querySelector('#studio-pasteboard');
  if(!pb)return;
  updateCapacity();
  const x=pb.scrollLeft,y=pb.scrollTop;
  pb.innerHTML=studioArtboard();applyZoom();pb.scrollLeft=x;pb.scrollTop=y;
  const palette=document.querySelector('#studio-palette'),layers=document.querySelector('#studio-layers');
  if(palette)palette.innerHTML=studioPalette();
  if(layers)layers.innerHTML=studioLayers();
  const warning=document.querySelector('#free-conflict');
  if(warning)warning.hidden=!freeConflicts().has(freeSelection);
}
function paintCell(i){
  const node=document.querySelector(`[data-grid-cell="${i}"]`),cell=templateDraft.grid.cells[i];
  if(!node||!cell)return;
  node.querySelector('.cell-text').textContent=gridCellText(cell);
  node.style.textAlign=cell.align;
  node.style.justifyContent=cell.align==='center'?'center':cell.align==='right'?'flex-end':'flex-start';
  if(cell.font_size)node.style.setProperty('--cell-pt',cell.font_size);else node.style.removeProperty('--cell-pt');
}
function paintGridSelection(){
  document.querySelectorAll('[data-grid-cell]').forEach(node=>{const selected=gridSelection.includes(Number(node.dataset.gridCell));node.classList.toggle('selected',selected);node.setAttribute('aria-pressed',String(selected));});
}
// Called while grid boundaries are dragged: update sizes in place.
function fitGridBoundary(handle, event){
  const {grid}=templateDraft;
  const {gridBoundary:axis,boundaryIndex,segmentStart,segmentEnd,gridOuter}=handle.dataset;
  const index=Number(boundaryIndex), vertical=axis==='cols';
  const start=vertical?'col':'row', cross=vertical?'row':'col';
  const preview=handle.closest('.grid-preview');
  const candidates=grid.cells.map((cell,i)=>({cell,i})).filter(({cell})=>
    cell[start]+cell[start+'_span']===index+1 &&
    cell[cross]<Number(segmentEnd) && cell[cross]+cell[cross+'_span']>Number(segmentStart));
  const target=candidates.find(({i})=>{
    if(event.type==='keydown')return i===gridSelection[0];
    const rect=preview.querySelector(`[data-grid-cell="${i}"]`).getBoundingClientRect();
    return vertical?event.clientY>=rect.top&&event.clientY<rect.bottom:
      event.clientX>=rect.left&&event.clientX<rect.right;
  })||candidates[0];
  if(!target||target.cell.key==='empty')return;
  const button=preview.querySelector(`[data-grid-cell="${target.i}"]`);
  const probe=button.querySelector('.cell-text').cloneNode(true);
  Object.assign(probe.style,{
    position:'absolute',visibility:'hidden',maxWidth:'none',padding:'var(--px)',
    width:vertical?'max-content':button.clientWidth+'px'
  });
  button.append(probe);
  const rect=probe.getBoundingClientRect();
  probe.remove();
  const sizes=grid[axis];
  const before=sizes.slice(target.cell[start],index).reduce((a,b)=>a+b,0);
  const needed=Math.ceil((vertical?rect.width:rect.height)/studioMmPx*10)/10-before;
  const total=sizes.reduce((a,b)=>a+b,0);
  const maximum=gridOuter?(vertical?190:130)-total+sizes[index]:sizes[index]+sizes[index+1]-GRID_MIN_MM;
  const size=round1(Math.max(GRID_MIN_MM,Math.min(maximum,needed)));
  if(size===sizes[index])return;
  checkpoint();
  templateDraft.grid=gridOuter?resizeGridOuter(grid,axis,total+size-sizes[index]):
    resizeGridAxis(grid,axis,index,size);
  gridSelection=[target.i];
  templateDirty=true;
  paintGridSizes();
  message=needed>maximum?'인접 칸과 라벨 크기 제한 안에서 최대한 맞췄습니다.':'';
  render();
  document.querySelector(`[data-grid-cell="${target.i}"]`)?.focus({preventScroll:true});
}

document.addEventListener('dblclick',event=>{
  const handle=event.target.closest('.studio [data-grid-boundary]');
  if(handle&&!busy)fitGridBoundary(handle,event);
});
document.addEventListener('keydown',event=>{
  const handle=event.target.closest('.studio [data-grid-boundary]');
  if(handle&&event.key==='Enter'&&!busy){
    event.preventDefault();
    fitGridBoundary(handle,event);
  }
});

function paintGridSizes(){
  const grid=templateDraft.grid,preview=document.querySelector('.studio .grid-preview'),board=document.querySelector('#artboard');
  if(!preview||!board)return;
  const sum=list=>list.reduce((a,b)=>a+b,0),width=round1(sum(grid.cols)),height=round1(sum(grid.rows));
  templateDraft.width=width;templateDraft.height=height;updateCapacity();
  const widthInput=document.querySelector('#tpl-width'),heightInput=document.querySelector('#tpl-height');
  if(widthInput)widthInput.value=width.toFixed(1);
  if(heightInput)heightInput.value=height.toFixed(1);
  board.style.setProperty('--w',width);board.style.setProperty('--h',height);
  preview.style.gridTemplateColumns=grid.cols.map(n=>'minmax(0,'+n+'fr)').join(' ');
  preview.style.gridTemplateRows=grid.rows.map(n=>'minmax(0,'+n+'fr)').join(' ');
  for(const axis of ['rows','cols']){
    grid[axis].forEach((n,i)=>{const input=document.querySelector(`[data-grid-axis="${axis}"][data-grid-axis-index="${i}"]`);if(input){input.value=n.toFixed(1);input.parentElement.title=(axis==='cols'?'열 ':'행 ')+(i+1)+': '+n.toFixed(1)+'mm';}});
    preview.querySelectorAll(`[data-grid-boundary="${axis}"]`).forEach(node=>{
      const i=Number(node.dataset.boundaryIndex),total=sum(grid[axis]),percent=sum(grid[axis].slice(0,i+1))/total*100;
      node.style[axis==='cols'?'left':'top']=percent+'%';
      const other=axis==='cols'?'rows':'cols',all=sum(grid[other]),start=sum(grid[other].slice(0,Number(node.dataset.segmentStart)))/all*100,end=sum(grid[other].slice(0,Number(node.dataset.segmentEnd)))/all*100;
      node.style[axis==='cols'?'top':'left']=start+'%';node.style[axis==='cols'?'height':'width']=(end-start)+'%';
    });
  }
  schedulePreview();
}
// Snap guides while a free block is dragged.
function studioGuides(i){
  const canvas=document.querySelector('#tpl-canvas'),item=templateDraft.elements[i];
  if(!canvas||!item)return;
  const w=Number(templateDraft.width),h=Number(templateDraft.height),gx=canvas.querySelector('.snap-guide.x'),gy=canvas.querySelector('.snap-guide.y');
  const xs=[0,w,w/2],ys=[0,h,h/2];
  templateDraft.elements.forEach((e,j)=>{if(j!==i){xs.push(Number(e.x),Number(e.x)+Number(e.width));ys.push(Number(e.y),Number(e.y)+Number(e.height));}});
  const x=Number(item.x),y=Number(item.y),hitX=[x,x+Number(item.width),x+Number(item.width)/2].map(v=>xs.find(g=>Math.abs(g-v)<0.05)).find(v=>v!==undefined);
  const hitY=[y,y+Number(item.height),y+Number(item.height)/2].map(v=>ys.find(g=>Math.abs(g-v)<0.05)).find(v=>v!==undefined);
  gx.hidden=hitX===undefined;gy.hidden=hitY===undefined;
  if(hitX!==undefined)gx.style.left=hitX/w*100+'%';
  if(hitY!==undefined)gy.style.top=hitY/h*100+'%';
}

/* ---------- history ---------- */
const snapshot=()=>JSON.stringify({d:templateDraft,m:templateMode});
function syncHistoryButtons(){
  const undo=document.querySelector('#studio-undo'),redo=document.querySelector('#studio-redo');
  if(undo)undo.disabled=busy||studioHistory.past.length<2;
  if(redo)redo.disabled=busy||!studioHistory.future.length;
}
function checkpoint(){
  const s=snapshot();
  if(studioHistory.past.at(-1)!==s){
    studioHistory.past.push(s);
    if(studioHistory.past.length>100)studioHistory.past.shift();
    if(studioHistory.past.length>1)studioHistory.future=[];
  }
  syncHistoryButtons();
}
function restoreSnapshot(s){
  const {d,m}=JSON.parse(s);
  templateDraft=d;templateMode=m;templateDirty=true;previousBlocks=null;message='';
  gridSelection=gridSelection.filter(i=>i<d.grid.cells.length);if(!gridSelection.length)gridSelection=[0];
  if(freeSelection!==null&&freeSelection>=d.elements.length)freeSelection=d.elements.length?d.elements.length-1:null;
  render();
}
function studioUndo(){checkpoint();if(studioHistory.past.length<2)return;studioHistory.future.push(studioHistory.past.pop());restoreSnapshot(studioHistory.past.at(-1));}
function studioRedo(){if(!studioHistory.future.length)return;const s=studioHistory.future.pop();studioHistory.past.push(s);restoreSnapshot(s);}
function studioReset(){
  studioHistory={past:[],future:[]};freeSelection=templateDraft.elements?.length?0:null;
  Object.assign(studioPreview,{warnings:[],key:'',error:''});
}

/* ---------- PDF preview ---------- */
function previewRequest(format='png'){
  const r=studioSampleRow();
  return {layout:draftLayout(),row:Object.fromEntries([...keys,'kc_required','label_copy'].map(k=>[k,String(r[k]??'')])),view:studioPreview.view,format};
}
function paintPreview(){
  const body=document.querySelector('#preview-body'),state=document.querySelector('#preview-state');
  if(body)body.innerHTML=previewBody();
  if(state)state.textContent=previewStateText();
  document.querySelectorAll('.studio .overflow').forEach(n=>n.classList.remove('overflow'));
  if(studioPreview.mode!==templateMode)return;
  for(const w of studioPreview.warnings){
    const node=w.kind==='cell'?document.querySelector(`[data-grid-cell="${w.index}"]`):w.kind==='element'?document.querySelector(`[data-drag-element="${w.index}"]`):null;
    node?.classList.add('overflow');
  }
}
function schedulePreview(delay=650){
  clearTimeout(previewTimer);
  previewTimer=setTimeout(()=>refreshPreview(),delay);
}
const cleanError=text=>/Input should|Field required/.test(text)?'입력값 범위를 확인하세요.':String(text).replace(/Value error, /g,'');
async function refreshPreview(force=false){
  if(!document.querySelector('.studio'))return;
  const body=previewRequest(),key=JSON.stringify(body);
  if(!force&&key===studioPreview.key)return;
  const seq=++previewSeq,{width,height,font_size}=body.layout;
  const problem=!(width>0&&width<=190&&height>0&&height<=130&&font_size>=1&&font_size<=18)?'가로와 세로는 0보다 커야 합니다. 최대 크기는 190 × 130mm이고 글자는 1~18pt입니다.'
    :templateMode==='free'&&freeConflicts().size?'겹치거나 라벨 밖에 있는 블록이 있어 그릴 수 없습니다. 빨간 블록의 위치나 크기를 고쳐 주세요.':'';
  if(problem){Object.assign(studioPreview,{key,error:problem,warnings:[],loading:false});paintPreview();return;}
  studioPreview.loading=true;studioPreview.key=key;paintPreview();
  try{
    const result=await (await api('/api/template-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:key})).json();
    if(seq!==previewSeq)return;
    Object.assign(studioPreview,{image:result.image,warnings:result.warnings,columns:result.columns,lines:result.lines,mode:body.layout.grid?'grid':'free',error:''});
  }catch(err){
    if(seq!==previewSeq)return;
    studioPreview.error=cleanError(err.message);studioPreview.warnings=[];
  }finally{
    if(seq===previewSeq){studioPreview.loading=false;paintPreview();}
  }
}
async function openPreviewPdf(){
  if(openingPreviewPdf)return;
  openingPreviewPdf=true;
  const button=document.querySelector('#preview-open');
  button.disabled=true;
  const win=window.open('','_blank');
  try{
    if(win){
      win.opener=null;
      win.document.title='라벨 PDF 미리보기';
      win.document.body.textContent='PDF를 생성하고 있습니다.';
    }
    const response=await api('/api/template-preview',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(previewRequest('pdf'))
    });
    const blob=await response.blob();
    if(blob.type!=='application/pdf'||!blob.size)throw Error('PDF 응답을 받지 못했습니다.');
    if(win&&!win.closed){
      const url=URL.createObjectURL(blob);
      win.location.replace(url);
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }else{
      download('template-preview.pdf',blob,'application/pdf');
      await showNotice('새 창을 열 수 없어 PDF를 다운로드했습니다.');
    }
  }catch(err){
    win?.close();
    await showNotice(cleanError(err.message));
  }finally{
    openingPreviewPdf=false;
    const current=document.querySelector('#preview-open');
    if(current)current.disabled=busy;
  }
}

/* ---------- editing helpers ---------- */
function studioInput(t){
  const d=templateDraft;
  if(t.name==='template_mode'||t.dataset.gridAxis!==undefined)return;
  if(t.name==='preview_view'){studioPreview.view=t.value;refreshPreview(true);return;}
  if(t.id==='preview-sample'){studioPreview.sample=Number(t.value);studioSyncCanvas();refreshPreview(true);return;}
  if(t.dataset.gridField!==undefined){
    const key=t.dataset.gridField,cell=d.grid.cells[gridSelection[0]];
    if(key==='key'||!cell)return;
    cell[key]=key==='font_size'?(t.value===''?null:Number(t.value)):t.value;
    markDirty();paintCell(gridSelection[0]);schedulePreview();return;
  }
  if(t.dataset.gridMulti!==undefined){
    const key=t.dataset.gridMulti;
    for(const i of gridSelection){const cell=d.grid.cells[i];if(!cell||cell.key==='empty')continue;cell[key]=key==='font_size'?(t.value===''?null:Number(t.value)):t.value;paintCell(i);}
    markDirty();schedulePreview();return;
  }
  if(t.dataset.element!==undefined){
    const el=d.elements[Number(t.dataset.elementIndex)],key=t.dataset.element;
    if(!el)return;
    if(key==='key'){applyFieldKey(el,t.value);const label=t.closest('#inspector-selection');if(label){label.querySelector('[data-element="label"]').value=el.label;const text=label.querySelector('#el-text');text.value=el.text;text.disabled=el.key!=='static';}}
    else el[key]=t.value;
    markDirty();studioSyncCanvas();schedulePreview();return;
  }
  if(t.name==='vendor'||t.name==='name'){d[t.name]=t.value;markDirty();return;}
  if(['width','height','font_size'].includes(t.name)){
    if(templateMode==='grid'&&t.name!=='font_size')return;
    if(templateMode==='grid'&&t.name==='font_size'&&t.validity.valid){
      d.grid=resetCellFontSizes(d.grid);
      const field=document.querySelector('#cell-font, #multi-font');
      if(field){field.value='';field.placeholder='기본 '+t.value;}
    }
    d[t.name]=t.value;markDirty();studioSyncCanvas();schedulePreview();
  }
}
function selectCell(i){gridSelection=[i];render();document.querySelector(`[data-grid-cell="${i}"]`)?.focus({preventScroll:true});}
function selectElement(i,focus='canvas'){
  freeSelection=i;render();
  (focus==='canvas'?document.querySelector(`[data-drag-element="${i}"]`):document.querySelector(`[data-select-element="${i}"]`))?.focus({preventScroll:true});
}
function addFreeElement(key,at=null,copy=null){
  const d=templateDraft,w=num(d.width,90),h=num(d.height,52);
  if(d.elements.length>=20){message='블록은 20개까지 추가할 수 있습니다.';render();return;}
  const lineHeight=Math.ceil((num(d.font_size,9)*PT_MM*1.25+0.6)*2)/2;
  const base={key,label:fieldPrefixes[key]??'',text:key==='static'?'새 문구':'',align:'left',height:lineHeight};
  let placed=null;
  for(const width of copy?[copy.width]:[w-8,Math.round((w-8)/2*10)/10,Math.min(20,w)]){
    const item=copy?{...copy,x:Number(copy.x),y:Number(copy.y)}:{...base,width:Math.max(1,round1(width)),x:at?Math.max(0,round1(at.x)):4,y:at?Math.max(0,round1(at.y)):Math.max(0,h-lineHeight-2)};
    const proposed=[...d.elements,item],position=snapBlock(proposed,proposed.length-1,item.x,item.y,w,h);
    if(position){placed={...item,...position};break;}
  }
  if(!placed){message='빈 공간이 없습니다. 라벨을 키우거나 기존 블록 크기를 줄여 주세요.';render();return;}
  d.elements.push(placed);templateDirty=true;message='';
  selectElement(d.elements.length-1);
}
function removeFreeElement(i){
  const list=templateDraft.elements;
  if(!list[i])return;
  if(list.length<=1){message='항목은 하나 이상 필요합니다.';render();return;}
  list.splice(i,1);templateDirty=true;message='';
  freeSelection=list.length?Math.min(i,list.length-1):null;
  render();
  if(freeSelection!==null)document.querySelector(`[data-drag-element="${freeSelection}"]`)?.focus({preventScroll:true});
}
function assignField(key,targets=gridSelection){
  if(templateMode!=='grid'){if(key!=='empty')addFreeElement(key);return;}
  const cells=targets.map(i=>templateDraft.grid.cells[i]).filter(Boolean);
  if(!cells.length){message='항목을 넣을 셀을 먼저 선택하세요.';render();return;}
  for(const cell of cells)applyFieldKey(cell,key);
  templateDirty=true;message='';gridSelection=[...targets];render();
  document.querySelector(`[data-grid-cell="${targets[0]}"]`)?.focus({preventScroll:true});
}
function copyItem(){
  let item;
  if(templateMode==='grid'){
    if(gridSelection.length!==1)return;
    const {key,label,text,align,font_size}=templateDraft.grid.cells[gridSelection[0]];
    item={key,label,text,align,font_size};
  }else{
    const block=templateDraft.elements[freeSelection];
    if(!block)return;
    item={...block};
  }
  studioClipboard={mode:templateMode,item};
  document.querySelector('#paste-item').disabled=false;
}
function pasteItem(){
  if(studioClipboard?.mode!==templateMode)return;
  const {item}=studioClipboard;
  if(templateMode==='free'){addFreeElement(item.key,null,item);return;}
  for(const i of gridSelection)Object.assign(templateDraft.grid.cells[i],item);
  templateDirty=true;message='';render();
  document.querySelector(`[data-grid-cell="${gridSelection[0]}"]`)?.focus({preventScroll:true});
}
function neighbourCell(index,key){
  const grid=templateDraft.grid,c=grid.cells[index];
  if(!c)return -1;
  const target={ArrowLeft:[c.row,c.col-1],ArrowRight:[c.row,c.col+c.col_span],ArrowUp:[c.row-1,c.col],ArrowDown:[c.row+c.row_span,c.col]}[key];
  const [r,col]=target;
  return grid.cells.findIndex(x=>x.row<=r&&r<x.row+x.row_span&&x.col<=col&&col<x.col+x.col_span);
}

/* ---------- events ---------- */
document.addEventListener('click',e=>{
  if(!e.target.closest('.studio')||busy)return;
  const t=e.target;
  if(t.closest('#library-toggle')){
    libraryOpen=!libraryOpen;
    document.querySelector('#library-content').hidden=!libraryOpen;
    document.querySelector('#library-toggle').setAttribute('aria-expanded',libraryOpen);
    return;
  }
  if(t.closest('#copy-item')){copyItem();return;}
  if(t.closest('#paste-item')){pasteItem();return;}
  if(t.closest('#dismiss-tip')){dismissStudioTip();return;}
  if(t.closest('#studio-undo')){studioUndo();return;}
  if(t.closest('#studio-redo')){studioRedo();return;}
  const zoom=t.closest('[data-zoom]');
  if(zoom){const z=zoom.dataset.zoom;if(z==='fit')setZoom('fit');else zoomStep(z==='in'?1:-1);return;}
  if(t.closest('#toggle-field-names')){studioFieldNames=!studioFieldNames;render();return;}
  if(t.closest('#preview-refresh')){refreshPreview(true);return;}
  if(t.closest('#preview-open')){openPreviewPdf();return;}
  const target=t.closest('[data-preview-target]');
  if(target){const [kind,index]=target.dataset.previewTarget.split(':');if(kind==='cell'&&templateMode==='grid')selectCell(Number(index));if(kind==='element'&&templateMode==='free')selectElement(Number(index));return;}
  const chip=t.closest('[data-palette]');
  if(chip){assignField(chip.dataset.palette);return;}
  const layer=t.closest('[data-select-element]');
  if(layer){selectElement(Number(layer.dataset.selectElement),'layer');return;}
  if(t.closest('[data-clear-cells]')){assignField('empty');return;}
  if(templateMode==='free'&&freeSelection!==null&&(t.id==='studio-pasteboard'||t.id==='tpl-canvas'||t.classList.contains('artboard'))){freeSelection=null;render();}
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(!t.closest('.studio'))return;
  if(t.dataset.element!==undefined||t.dataset.gridMulti!==undefined||(t.dataset.gridField!==undefined&&t.dataset.gridField!=='key')||['vendor','name','font_size'].includes(t.name)||(templateMode==='free'&&['width','height'].includes(t.name))){
    if(t.dataset.element==='align'||t.dataset.gridMulti==='align')studioSyncCanvas();
    checkpoint();
  }
});
document.addEventListener('keydown',e=>{
  if(!document.querySelector('#template-form')||document.querySelector('#workspace-dialog').open)return;
  const t=e.target,typing=t.matches('input,select,textarea')&&!['radio','checkbox'].includes(t.type),mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
  if(e.key==='Enter'&&typing&&t.closest('#template-form')&&t.tagName==='INPUT'&&!['tpl-vendor','tpl-name'].includes(t.id)){e.preventDefault();t.blur();return;}
  if(mod&&key==='s'){e.preventDefault();if(!busy)document.querySelector('#template-form').requestSubmit();return;}
  if(mod&&!typing&&(key==='z'||key==='y')){e.preventDefault();if(busy)return;if(key==='y'||e.shiftKey)studioRedo();else studioUndo();return;}
  if(mod&&!typing&&!busy&&!e.shiftKey&&!e.altKey&&(key==='c'||key==='v')&&
     (t===document.body||t.closest('.studio'))&&!t.isContentEditable&&!window.getSelection()?.toString()){
    const button=document.querySelector(key==='c'?'#copy-item':'#paste-item');
    if(button&&!button.disabled){e.preventDefault();button.click();}
    return;
  }
  if(typing||mod||e.altKey||busy||t.closest('[data-grid-boundary]'))return;
  const arrows=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
  if(templateMode==='grid'){
    const cell=t.closest('[data-grid-cell]');
    if(!cell)return;
    if(arrows.includes(e.key)){e.preventDefault();const next=neighbourCell(Number(cell.dataset.gridCell),e.key);if(next>=0)selectCell(next);return;}
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();assignField('empty');}
    return;
  }
  const onCanvas=t.closest('#studio-pasteboard')||t===document.body;
  if(!onCanvas||freeSelection===null)return;
  const el=templateDraft.elements[freeSelection];
  if(!el)return;
  if(e.key==='Escape'){freeSelection=null;render();return;}
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeFreeElement(freeSelection);return;}
  if(!arrows.includes(e.key))return;
  e.preventDefault();
  const step=e.shiftKey?0.1:1,dx={ArrowLeft:-step,ArrowRight:step}[e.key]||0,dy={ArrowUp:-step,ArrowDown:step}[e.key]||0;
  const box={x:round1(Number(el.x)+dx),y:round1(Number(el.y)+dy),width:Number(el.width),height:Number(el.height)};
  if(!fitsFree(freeSelection,box))return;
  dismissStudioTip();
  el.x=box.x;el.y=box.y;templateDirty=true;selectElement(freeSelection);
});
document.addEventListener('wheel',e=>{
  if(!e.ctrlKey||!e.target.closest('#studio-pasteboard'))return;
  e.preventDefault();
  setZoom(Math.max(1.2,Math.min(40,studioMmPx*(e.deltaY<0?1.12:1/1.12))));
},{passive:false});

// Resize the selected free block from its right, bottom or corner handle.
document.addEventListener('pointerdown',e=>{
  const handle=e.target.closest('[data-resize]');
  if(!handle||busy)return;
  const button=handle.closest('[data-drag-element]'),i=Number(button.dataset.dragElement),el=templateDraft.elements[i];
  studioResize={button,i,dir:handle.dataset.resize,startX:e.clientX,startY:e.clientY,width:Number(el.width),height:Number(el.height),box:button.closest('.template-canvas').getBoundingClientRect()};
  handle.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation();
});
document.addEventListener('pointermove',e=>{
  if(!studioResize)return;
  const r=studioResize,el=templateDraft.elements[r.i],w=Number(templateDraft.width),h=Number(templateDraft.height);
  const snap=(value,edges)=>{const hit=edges.find(g=>Math.abs(g-value)<=0.8);return hit??round1(value);};
  const xEdges=[w,...templateDraft.elements.flatMap((o,j)=>j===r.i?[]:[Number(o.x),Number(o.x)+Number(o.width)])];
  const yEdges=[h,...templateDraft.elements.flatMap((o,j)=>j===r.i?[]:[Number(o.y),Number(o.y)+Number(o.height)])];
  let width=Number(el.width),height=Number(el.height);
  if(r.dir!=='s')width=round1(snap(Number(el.x)+r.width+(e.clientX-r.startX)*w/r.box.width,xEdges)-Number(el.x));
  if(r.dir!=='e')height=round1(snap(Number(el.y)+r.height+(e.clientY-r.startY)*h/r.box.height,yEdges)-Number(el.y));
  const box={x:Number(el.x),y:Number(el.y),width,height};
  if(!fitsFree(r.i,box))return;
  el.width=width;el.height=height;templateDirty=true;
  r.button.style.width=width/w*100+'%';r.button.style.height=height/h*100+'%';
  for(const key of ['width','height']){const input=document.querySelector(`[data-element="${key}"][data-element-index="${r.i}"]`);if(input)input.value=el[key];}
});
document.addEventListener('pointerup',()=>{
  if(!studioResize)return;
  const {i}=studioResize;studioResize=null;selectElement(i);
});
document.addEventListener('pointercancel',()=>{if(studioResize){studioResize=null;render();}});

// Drag a field from the palette onto a grid cell or the free canvas.
document.addEventListener('dragstart',e=>{
  const chip=e.target.closest?.('[data-palette]');
  if(!chip)return;
  draggedField=chip.dataset.palette;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('text/plain',draggedField);
});
document.addEventListener('dragover',e=>{
  if(draggedField===null)return;
  const target=templateMode==='grid'?e.target.closest('[data-grid-cell]'):e.target.closest('#tpl-canvas');
  document.querySelectorAll('.field-drop').forEach(n=>{if(n!==target)n.classList.remove('field-drop');});
  if(!target)return;
  e.preventDefault();e.dataTransfer.dropEffect='copy';target.classList.add('field-drop');
});
document.addEventListener('drop',e=>{
  if(draggedField===null)return;
  const key=draggedField;draggedField=null;
  if(templateMode==='grid'){
    const cell=e.target.closest('[data-grid-cell]');
    if(!cell)return;
    e.preventDefault();assignField(key,[Number(cell.dataset.gridCell)]);return;
  }
  const canvas=e.target.closest('#tpl-canvas');
  if(!canvas||key==='empty')return;
  e.preventDefault();
  const rect=canvas.getBoundingClientRect(),w=num(templateDraft.width,90),h=num(templateDraft.height,52);
  addFreeElement(key,{x:(e.clientX-rect.left)/rect.width*w,y:(e.clientY-rect.top)/rect.height*h});
});
document.addEventListener('dragend',()=>{draggedField=null;document.querySelectorAll('.field-drop').forEach(n=>n.classList.remove('field-drop'));});
