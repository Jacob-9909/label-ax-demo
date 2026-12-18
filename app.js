'use strict';
const samples = [
  ['GD-2601-KR','윈터 베어 아크릴 키링',12000,'아크릴, 스틸 / 45x60mm','대한민국','화기 주의, 보호 필름 제거 후 사용','14세 이상','',120,120],
  ['GD-2602-KR','코지 코튼 에코백 (아이보리)',24000,'면 100% (10수) / 360x400mm','대한민국','찬물 단독 손세탁 권장','14세 이상','',80,80],
  ['GD-2603-KR','세라믹 머그컵 350ml',18000,'도자기제 / 350ml','대한민국','급격한 온도 변화 주의','14세 이상','',100,100],
  ['GD-2604-KR','홀로그램 리무버블 스티커팩',6500,'PET 리무버블 / 6매입','대한민국','직사광선 및 습기 보관 피함','','',150,150],
  ['GD-2605-KR','스노우 글로브 마그넷',15000,'레진, 네오디뮴 자석 / 50x50mm','중국','14세 이상 사용, 파손 주의','14세 이상','',60,55],
  ['GD-2606-KR','데일리 패브릭 파우치',19500,'폴리에스터 100% / 180x130mm','베트남','표백제 사용 금지','14세 이상','',90,90]
];
const keys = ['sku','name','price_krw','spec','origin','caution','age','kc','invoice_qty','label_qty'];
const fields = [
  ['sku','SKU'],['name','상품명'],['price_krw','가격 (원)'],['spec','재질 / 규격'],['origin','원산지'],['caution','취급 주의'],['age','사용 연령'],['kc','KC 번호'],['invoice_qty','인보이스 수량'],['label_qty','라벨 수량']
];
const routes=['#import','#review','#quantity','#labels','#templates'];
function currentStep(){
  return Math.max(0,routes.indexOf(location.hash));
}
let rows = [], step = currentStep(), editing = null, message = '', revision = 0, source = '', sources = [], busy = false;
let settings = {width: 90, height: 52, font_size: 9};
let productDraft = null;
function productChanged() {
  return productDraft && [...keys, 'kc_required'].some(key =>
    productDraft[key] !== String(rows[editing][key] ?? ''));
}
async function leaveProduct() {
  if (productChanged() && !(await showNotice('수정한 상품 정보를 저장하지 않고 나갈까요?', true))) return false;
  editing = null;
  productDraft = null;
  return true;
}
let sortBy='original', showSource=null, previewIndex=null, previewUrl='', drafts={};
let pdfPick={}, pdfNames={};
const openDetails=new Set();
let templates=[], templateOpen=step===4, templateEditing=null, templateDirty=false;
const templateFieldNames={name:'상품명',sku:'SKU',price_krw:'가격',spec:'규격 / 재질',origin:'원산지',age:'사용 연령',kc:'KC 번호',caution:'주의사항',static:'고정 문구'};
function defaultElements(width=90,height=52){const fields=[['name',''],['spec','규격: '],['origin','원산지: '],['age','연령: '],['caution','주의: '],['price_krw',''],['sku','SKU: ']];const h=Math.floor((height-6)/fields.length*10)/10;return fields.map(([key,label],i)=>({key,label,text:'',x:4,y:Math.round((3+i*h)*10)/10,width:Math.max(1,width-8),height:h,align:'left'}));}
const emptyTemplate=()=>({vendor:'',name:'',width:90,height:52,font_size:9,elements:defaultElements(),grid:createGrid(90,52)});
let templateSearch='';
let templateDraft=emptyTemplate(), previousBlocks=null, templateMode='grid', gridSelection=[0];
async function api(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) { const err = await response.json().catch(() => ({})); const detail=Array.isArray(err.detail)?err.detail.map(e=>e.msg).join(', '):err.detail;throw Error(detail || '서버 요청에 실패했습니다.'); }
  return response;
}
function showNotice(text,ask=false,title=ask?'작업 확인':'안내') {
  document.querySelector('#dialog-title').textContent=title;
  const dialog=document.querySelector('#workspace-dialog'),cancel=document.querySelector('#dialog-cancel');
  document.querySelector('#dialog-message').textContent=text;cancel.hidden=!ask;dialog.returnValue='';dialog.showModal();
  document.querySelector('#dialog-confirm').focus({preventScroll:true});
  return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true}));
}
async function persist(next, nextSettings = settings, clearSource = false) {
  busy = true; render();
  try {
    const result = await (await api('/api/workspace', {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,rows:next,settings:nextSettings,clear_source:clearSource})})).json();
    rows = next; settings = nextSettings; revision = result.revision; if(clearSource){source='';sources=[];} message = '';
    return true;
  } catch (err) { message = err.message; return false; }
  finally { busy = false; render(); }
}
function pdfImportSummary(modes, fileCount=1) {
  const counts=modes.reduce((acc,mode)=>(acc[mode]=(acc[mode]||0)+1,acc),{});
  return `PDF 분석 완료: ${fileCount>1?fileCount+'개 파일, ':''}${modes.length}쪽 중 ${Object.entries(counts).map(([mode,count])=>`${mode} ${count}쪽`).join(', ')}. 추출 결과를 확인해 주세요.`;
}
async function importPDF(files) {
  if(!files.length||busy)return;
  if(files.some(file=>!file.name.toLowerCase().endsWith('.pdf'))){
    await showNotice('PDF 파일만 함께 올릴 수 있습니다. 다른 형식의 파일을 제외해 주세요.');return;
  }
  if(files.length>10 || files.some(file=>file.size>20*1024*1024) || files.reduce((n,file)=>n+file.size,0)>40*1024*1024){message='PDF는 최대 10개, 파일당 20MB, 전체 40MB까지 선택할 수 있습니다.';render();return;}
  if (rows.length && !(await showNotice('현재 작업을 PDF에서 추출한 데이터로 교체할까요?',true))) return;
  busy = true; message = 'PDF를 분석하고 있습니다. OCR이 필요한 경우 시간이 걸릴 수 있습니다.'; render();
  try {
    const form = new FormData(); for(const file of files) form.append('files',file);
    const result = await (await api('/api/import-batch?revision='+revision,{method:'POST',body:form})).json();
    rows=result.rows; revision=result.revision; sources=result.sources;source=sources[0]?.name||'';showSource=null;drafts={};openDetails.clear();pdfPick={};pdfNames={};clearPreview();
    message=pdfImportSummary(result.modes,sources.length);
  } catch(err) { message=err.message; }
  finally { busy=false; render(); }
}
const $ = s => document.querySelector(s);
const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const integer = value => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value));
function fieldErrors(row, index, scope=rows) {
  const errors = {};
  for (const [key,label] of fields.slice(0,7)) {
    if (!String(row[key] ?? '').trim()) errors[key] = label+' 입력 필요';
  }
  if (row.kc_required === '예' && !String(row.kc || '').trim()) errors.kc = 'KC 번호 입력 필요';
  if (!['예','아니요'].includes(row.kc_required)) errors.kc_required = 'KC 인증 대상 여부 선택 필요';
  if (row.price_krw && !integer(row.price_krw)) errors.price_krw = '가격은 숫자로 입력하세요';
  if (row.sku && !/^[\x20-\x7e]+$/.test(row.sku)) errors.sku = 'SKU는 영문, 숫자, 기호로 입력하세요';
  if (row.sku && scope.some((r,i) => i!==index && String(r.sku??'').trim()===row.sku.trim())) errors.sku = '다른 상품과 중복된 SKU입니다';
  return errors;
}
function issues(row) { return Object.values(fieldErrors(row,rows.indexOf(row))); }
function markFields(form) {
  const row = Object.fromEntries(new FormData(form));
  const errors = fieldErrors(row,editing);
  for(const key of ['invoice_qty','label_qty']){
    if(!integer(row[key]) || Number(row[key])<1) errors[key]='1 이상의 정수를 입력하세요';
  }
  if(!errors.invoice_qty && !errors.label_qty && qtyIssue(row)) errors.label_qty='인보이스 수량과 다릅니다';
  for(const input of form.querySelectorAll('[name]')){
    const error=errors[input.name];
    input.setAttribute('aria-invalid',String(!!error));
    const hint=document.getElementById(input.id+'-error');
    if(!error){hint?.remove();input.removeAttribute('aria-describedby');continue;}
    const note=hint ?? document.createElement('small');
    note.id=input.id+'-error';
    note.textContent=error;
    input.setAttribute('aria-describedby',note.id);
    if(!hint) input.after(note);
  }
}
function qtyIssue(row) { return !integer(row.invoice_qty) || !integer(row.label_qty) || Number(row.invoice_qty) < 1 || Number(row.label_qty) < 1 || Number(row.invoice_qty) !== Number(row.label_qty); }
function total() { return rows.reduce((n,r) => n + (integer(r.label_qty) ? Number(r.label_qty) : 0),0); }
const pdfFileBase=value=>String(value??'').replace(/[\u0000-\u001f\u007f\/\\:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim().replace(/\.pdf$/i,'').replace(/^\.+/,'').slice(0,100).trim();
const pdfPicked=i=>pdfPick[i]!==false;
const pdfName=i=>pdfNames[i]??rows[i].name;
function templateSummary(row){
  const applied=templates.find(t=>t.id===row.template_id);
  if(!applied)return row.template_id?'저장된 양식 사본':row.layout?'개별 설정':'기본 라벨';
  return esc(applied.vendor)+' / '+esc(applied.name)+(applied.revision!==row.template_revision?' (이전 버전)':'');
}
function pdfTargets() {
  return `<section class="pdf-targets" aria-label="PDF 생성 대상">
    <div class="batch-controls">
      <label class="pick-all"><input type="checkbox" id="pdf-pick-all" ${rows.length&&rows.every((_,i)=>pdfPicked(i))?'checked':''} ${busy?'disabled':''}>전체 선택</label>
    <select id="batch-template" aria-label="선택 상품에 적용할 템플릿"><option value="">업체별 템플릿 선택</option><option value="default">기본 라벨로 복원</option>
    ${templates.map(t=>`<option value="${t.id}">${esc(t.vendor)} / ${esc(t.name)}</option>`).join('')}</select>
    <button class="btn" id="batch-apply" disabled>선택 상품에 적용</button>
    <button class="row-link" id="open-studio" data-go="4">템플릿 디자인 (${templates.length})</button>
    <span id="batch-result" role="status"></span>${sortControl()}</div>
    <div class="pdf-target-list" role="region" aria-label="출력 상품 목록" tabindex="0">
      <div class="target-columns" aria-hidden="true"><span>상품명</span><span>SKU</span><span>수량</span><span>템플릿</span><span>파일명</span><span>편집</span></div>
      ${sortedRows().map(({r,i})=>`<div class="pdf-target">
        <label class="pdf-target-pick">
          <input type="checkbox" data-pdf-pick="${i}" ${pdfPicked(i)?'checked':''} ${busy?'disabled':''}>
          ${r.image?productImage(r):'<span class="product-placeholder ui-icon" aria-hidden="true">&#xf663;</span>'}
          <b title="${esc(r.name)}">${esc(r.name)}</b>
        </label>
        <span class="target-sku" title="${esc(r.sku)}"><span class="sr-only">SKU </span>${esc(r.sku)}</span>
        <strong class="target-qty">${esc(r.label_qty)}장</strong>
        <div class="target-details"><span class="sr-only">템플릿 </span><span class="applied-template" title="${templateSummary(r)}">${templateSummary(r)}</span></div>
        <label class="pdf-target-name">
          <span class="sr-only">${esc(r.name)} 파일명</span>
          <input data-pdf-name="${i}" value="${esc(pdfName(i))}" placeholder="${esc(r.sku)}" maxlength="100" ${busy||!pdfPicked(i)?'disabled':''}>
          <span>.pdf</span>
          <small data-unsaved="${i}" ${drafts[i]?'':'hidden'}>미저장</small>
        </label>
        <div class="target-footer">
          <button type="button" class="row-link" data-detail="${i}" aria-label="${esc(r.name)} 상세 편집" aria-controls="label-detail-${i}" aria-expanded="${openDetails.has(i)}">${openDetails.has(i)?'접기':'상세 편집'}</button>
        </div>
      </div>
    <div class="label-detail" id="label-detail-${i}" ${openDetails.has(i)?'':'hidden'}>${openDetails.has(i)?labelCard(r,i):''}</div>`).join('')}</div>
  </section>`;
}
function missingFields(row) {
  const layout=row.layout??settings;
  const slots=layout.grid?.cells??layout.elements;
  if(!slots)return [];
  return Object.keys(templateFieldNames).filter(key=>key!=='static' &&
    (key!=='kc'||row.kc_required==='예') && !slots.some(slot=>slot.key===key));
}
function selectedProducts(){
  return sortedRows().filter(({i})=>pdfPicked(i));
}
function syncPrintButton(){
  if(!$('#print'))return;
  const selected=selectedProducts();
  const count=selected.reduce((sum,{r})=>sum+Number(r.label_qty||0),0);
  const errors=new Map(), warnings=new Map();
  function group(map,reason,index){
    if(!map.has(reason))map.set(reason,[]);
    map.get(reason).push(index);
  }
  const scope=selected.map(({r})=>r);
  selected.forEach(({r,i},index)=>{
    const missing=missingFields(r);
    if(drafts[i])group(errors,'수정한 텍스트를 저장하세요.',i);
    if(Object.keys(fieldErrors(r,index,scope)).length||qtyIssue(r))group(errors,'상품 정보와 수량을 확인하세요.',i);
    if(missing.includes('kc'))group(errors,'템플릿에 KC 번호를 추가하세요.',i);
    else if(missing.length)group(warnings,'미표시 항목: '+missing.map(k=>templateFieldNames[k]).join(', '),i);
  });
  const limit=!selected.length?'생성할 상품을 선택하세요.':count>1000?'한 번에 1,000장까지 출력할 수 있습니다.':'';
  const blocked=!!limit||errors.size>0;
  const status=$('#print-status');
  const lines=(groups,kind)=>Array.from(groups,([reason,indices],n)=>
    `<div class="print-issue ${kind}">
      <span>${esc(reason)}</span>
      <button class="row-link" aria-expanded="false" aria-controls="${kind}-${n}" data-affected>상품 ${indices.length}개 보기</button>
      <div id="${kind}-${n}" hidden>${indices.map(i=>`<button class="row-link" data-jump="${i}">${esc(rows[i].sku||rows[i].name||'상품 '+(i+1))}</button>`).join('')}</div>
    </div>`).join('');
  $('.print-summary').innerHTML=`<span>선택한 상품 <strong>${selected.length}개</strong></span><span>출력 수량 <strong>${Number.isSafeInteger(count)?count.toLocaleString()+'장':'확인 필요'}</strong></span>`;
  const html=`${limit?`<strong class="print-error">${limit}</strong>`:''}${lines(errors,'print-error')}${lines(warnings,'print-warning')}`;
  if(status.innerHTML!==html)status.innerHTML=html;
  $('#print').disabled=$('#preflight').disabled=busy||blocked;
  $('#batch-apply').disabled=busy||!selected.length||!$('#batch-template').value;
  $('#pdf-pick-all').indeterminate=selected.length>0&&selected.length<rows.length;
  return Array.from(warnings,([reason,names])=>`${names.length}개 상품 ${reason}`);
}
async function applyTemplate(indices,id){
  const template=id==='default'?{vendor:'기본',name:'기본 라벨'}:templates.find(t=>t.id===Number(id));
  if(!template||!indices.length)return;
  if(indices.some(i=>drafts[i])){await showNotice('선택한 상품의 라벨 텍스트를 먼저 저장하세요.');render();return;}
  if((indices.length>1||indices.some(i=>rows[i].layout))&&
    !await showNotice(`${indices.length}개 상품의 라벨 구성을 ${template.vendor} / ${template.name} 양식으로 바꿀까요?`,true,'템플릿 변경')){render();return;}
  const next=rows.map((row,i)=>{
    if(!indices.includes(i))return row;
    if(id==='default'){
      const {template_id,template_revision,layout,...product}=row;
      return product;
    }
    return {...row,layout:structuredClone(template.layout),template_id:template.id,template_revision:template.revision};
  });
  if(!await persist(next))return;
  clearPreview();
  render();
  const result=$('#batch-result');
  result.textContent=`${indices.length}개 상품에 ${id==='default'?'기본 라벨 복원':'템플릿 적용'} 완료`;
  setTimeout(()=>{result.textContent='';},3500);
}
function download(name,content,type) { const a=document.createElement('a'); const url=URL.createObjectURL(new Blob([content],{type})); a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
function sortedRows() {
  const list=rows.map((r,i)=>({r,i}));
  if(sortBy==='sku'||sortBy==='name') list.sort((a,b)=>String(a.r[sortBy]).localeCompare(String(b.r[sortBy]),'ko',{numeric:true}));
  if(sortBy==='issues') list.sort((a,b)=>(issues(b.r).length+Number(qtyIssue(b.r)))-(issues(a.r).length+Number(qtyIssue(a.r))));
  if(sortBy==='quantity') list.sort((a,b)=>(Number(b.r.label_qty)||0)-(Number(a.r.label_qty)||0));
  return list;
}
function sortControl() {return `<label class="sort-control">정렬 <select id="sort-by"><option value="original" ${sortBy==='original'?'selected':''}>입력 순서</option><option value="sku" ${sortBy==='sku'?'selected':''}>SKU 순</option><option value="name" ${sortBy==='name'?'selected':''}>상품명 순</option><option value="issues" ${sortBy==='issues'?'selected':''}>확인 필요 순</option><option value="quantity" ${sortBy==='quantity'?'selected':''}>라벨 수량 많은 순</option></select></label>`;}
function clearPreview(){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';previewIndex=null;}
async function showPdfPreview(i) {
  clearPreview();previewIndex=i;busy=true;message='PDF 미리보기를 만들고 있습니다.';render();
  try { const response=await api('/api/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,rows,settings,index:i})});previewUrl=URL.createObjectURL(await response.blob());message=''; }
  catch(err){previewIndex=null;message=err.message;}
  finally{busy=false;render();}
}
function gridCellText(cell) {
  if(cell.key==='empty')return '빈 셀';
  return cell.label+slotSampleValue(cell);
}
function gridBoundaryHandles(grid) {
  return ['cols','rows'].flatMap(axis=>grid[axis].flatMap((_,i)=>{
    const outer=i===grid[axis].length-1, other=axis==='cols'?'rows':'cols';
    const percent=grid[axis].slice(0,i+1).reduce((a,b)=>a+b,0)/grid[axis].reduce((a,b)=>a+b,0)*100;
    const segments=outer?[{start:0,end:grid[other].length}]:gridBoundarySegments(grid,axis,i);
    return segments.map(segment=>{const total=grid[other].reduce((a,b)=>a+b,0),start=grid[other].slice(0,segment.start).reduce((a,b)=>a+b,0)/total*100,end=grid[other].slice(0,segment.end).reduce((a,b)=>a+b,0)/total*100;
      const extent=axis==='cols'?`top:${start}%;height:${end-start}%;bottom:auto`:`left:${start}%;width:${end-start}%;right:auto`;
      return `<button type="button" class="grid-boundary grid-boundary-${axis} ${outer?'grid-boundary-outer':''}" data-grid-boundary="${axis}" data-boundary-index="${i}" data-segment-start="${segment.start}" data-segment-end="${segment.end}" ${outer?'data-grid-outer="true"':''} style="${axis==='cols'?'left':'top'}:${percent}%;${extent}" aria-label="${axis==='cols'?'열':'행'} ${i+1} ${outer?'바깥':'내부'} 경계선 조절" title="${outer?'끌어서 라벨 크기 조절':'끌어서 인접 칸 크기 조절'}"></button>`;
    });
  })).join('');
}
function gridIndexAtPoint(grid,rect,x,y){
  const coord=(sizes,position,length)=>{const total=sizes.reduce((a,b)=>a+b,0),p=Math.max(0,Math.min(total-0.0001,position/length*total));let cursor=0;for(let i=0;i<sizes.length;i++){cursor+=sizes[i];if(p<cursor)return i;}return sizes.length-1;};
  const col=coord(grid.cols,x-rect.left,rect.width),row=coord(grid.rows,y-rect.top,rect.height);
  return grid.cells.findIndex(c=>c.row<=row&&c.col<=col&&row<c.row+c.row_span&&col<c.col+c.col_span);
}
function filterTemplates(){
  const search=$('#template-search');
  if(!search)return;
  const query=search.value.trim().toLowerCase();
  let found=false;
  for(const item of document.querySelectorAll('.template-items>div')){
    item.hidden=!item.dataset.title.toLowerCase().includes(query);
    if(!item.hidden)found=true;
  }
  $('#no-template').hidden=found;
}
function provenance(r){const file=sources.find(s=>s.index===r.source_index);return file?`<small class="source-provenance">${esc(file.name)} / ${r.source_page}쪽</small>`:'';}
const filters={1:false,2:false};
let quantityDrafts={};
const needsReview=r=>issues(r).length||qtyIssue(r);
function visibleRows(){
  return sortedRows().filter(({r})=>!filters[step]||(step===2?qtyIssue(r):needsReview(r)));
}
function filterControl(){
  return `<label><input type="checkbox" id="issues-only" ${filters[step]?'checked':''}> ${step===2?'수량 오류만':'확인할 상품만'}</label>`;
}
function openEditor(i){
  editing=i;
  render();
  ($('#edit-form [aria-invalid="true"]') ?? $('#f-name')).focus();
}
function sourcePane(row){
  if(!sources.some(file=>file.index===row.source_index))return '';
  const url=`/api/source.pdf?index=${Number(row.source_index)}#page=${Number(row.source_page)}`;
  return `<aside class="original-document">${provenance(row)}<a href="${url}" target="_blank" rel="noopener">원본 새 창에서 열기</a><iframe src="${url}" title="상품 원본 ${Number(row.source_page)}쪽"></iframe></aside>`;
}
function qtyInput(r,i,key){
  const value=quantityDrafts[i]?.[key]??r[key];
  return `<input class="qty-input" data-qty="${key}" data-index="${i}" aria-label="${esc(r.sku)} ${key==='label_qty'?'라벨':'인보이스'} 수량" value="${esc(value)}" inputmode="numeric" maxlength="10">`;
}
function productImage(r) { return r.image?`<img class="thumb" src="${esc(r.image)}" alt="${esc(r.name)} 상품 이미지">`:`<span class="no-image">이미지 없음</span>`; }
// Tile order in the local flag-icons 7.9.0 sprite.
const originCodes='AWABW AFAFG AOAGO AIAIA AXALA ALALB ADAND AEARE ARARG AMARM ASASM AQATA TFATF AGATG AUAUS ATAUT AZAZE BIBDI BEBEL BJBEN BQBES BFBFA BDBGD BGBGR BHBHR BSBHS BABIH BLBLM BYBLR BZBLZ BMBMU BOBOL BRBRA BBBRB BNBRN BTBTN BVBVT BWBWA CFCAF CACAN CCCCK CHCHE CLCHL CNCHN CICIV CMCMR CDCOD CGCOG CKCOK COCOL KMCOM CVCPV CRCRI CUCUB CWCUW CXCXR KYCYM CYCYP CZCZE DEDEU DJDJI DMDMA DKDNK DODOM DZDZA ECECU EGEGY ERERI EHESH ESESP EEEST ETETH FIFIN FJFJI FKFLK FRFRA FOFRO FMFSM GAGAB GBGBR GEGEO GGGGY GHGHA GIGIB GNGIN GPGLP GMGMB GWGNB GQGNQ GRGRC GDGRD GLGRL GTGTM GFGUF GUGUM GYGUY HKHKG HMHMD HNHND HRHRV HTHTI HUHUN IDIDN IMIMN ININD IOIOT IEIRL IRIRN IQIRQ ISISL ILISR ITITA JMJAM JEJEY JOJOR JPJPN KZKAZ KEKEN KGKGZ KHKHM KIKIR KNKNA KRKOR KWKWT LALAO LBLBN LRLBR LYLBY LCLCA LILIE LKLKA LSLSO LTLTU LULUX LVLVA MOMAC MFMAF MAMAR MCMCO MDMDA MGMDG MVMDV MXMEX MHMHL MKMKD MLMLI MTMLT MMMMR MEMNE MNMNG MPMNP MZMOZ MRMRT MSMSR MQMTQ MUMUS MWMWI MYMYS YTMYT NANAM NCNCL NENER NFNFK NGNGA NINIC NUNIU NLNLD NONOR NPNPL NRNRU NZNZL OMOMN PKPAK PAPAN PNPCN PEPER PHPHL PWPLW PGPNG PLPOL PRPRI KPPRK PTPRT PYPRY PSPSE PFPYF QAQAT REREU ROROU RURUS RWRWA SASAU SDSDN SNSEN SGSGP GSSGS SHSHN SJSJM SBSLB SLSLE SVSLV SMSMR SOSOM PMSPM RSSRB SSSSD STSTP SRSUR SKSVK SISVN SESWE SZSWZ SXSXM SCSYC SYSYR TCTCA TDTCD TGTGO THTHA TJTJK TKTKL TMTKM TLTLS TOTON TTTTO TNTUN TRTUR TVTUV TWTWN TZTZA UGUGA UAUKR UMUMI UYURY USUSA UZUZB VAVAT VCVCT VEVEN VGVGB VIVIR VNVNM VUVUT WFWLF WSWSM YEYEM ZAZAF ZMZMB ZWZWE'.split(' ');
const originIndex=new Map();
const countryKey=value=>String(value).replace(/\s/g,'').toUpperCase();
for(const locale of ['ko','en']){
  const names=new Intl.DisplayNames(locale,{type:'region'});
  originCodes.forEach((code,i)=>{
    const iso=code.slice(0,2);
    for(const key of [iso,code.slice(2),names.of(iso)])originIndex.set(countryKey(key),i);
  });
}
for(const [name,code] of Object.entries({'한국':'KR','대한민국':'KR','KOREA':'KR','REPUBLICOFKOREA':'KR','중화인민공화국':'CN','PRC':'CN','UK':'GB','대만':'TW','튀르키예':'TR','터키':'TR'})){
  originIndex.set(name,originIndex.get(code));
}
function originLabel(value){
  const i=originIndex.get(countryKey(value??''));
  const flag=i===undefined?'':`<span aria-hidden="true" class="origin-flag" style="background-position:-${i%16*20}px -${Math.floor(i/16)*15}px"></span>`;
  return flag+esc(value||'미입력');
}
function table() { return `<div class="table-wrap"><table><thead><tr><th>상품 이미지</th><th>SKU</th><th>상품명</th><th>원산지</th><th>정보 확인</th><th>수량 대조</th><th></th></tr></thead><tbody>${visibleRows().map(({r,i})=>`<tr class="${qtyIssue(r)?'qty-mismatch':''}"><td>${productImage(r)}</td><td class="sku">${esc(r.sku)}${provenance(r)}</td><td>${esc(r.name)}</td><td>${originLabel(r.origin)}</td><td><span class="status ${issues(r).length?'warn':'ok'}">${issues(r).length?'확인 '+issues(r).length+'건':'확인 완료'}</span></td><td><span class="status ${qtyIssue(r)?'bad':'ok'}">${qtyIssue(r)?'불일치':'일치'}</span></td><td><button class="row-link" data-edit="${i}">수정 →</button></td></tr>`).join('')}</tbody></table></div>`; }
function head(title,desc,badge) { return `<div class="section-head"><div><h2 tabindex="-1">${title}</h2><p>${desc}</p></div><span class="pill">${badge}</span></div>`; }
function render() {
  const activeStep=editing===null?step:1;
  const studio=editing===null&&step===4,keep=studio?studioScrollState():null;
  document.body.classList.toggle('studio-mode',studio);
  $('#open-templates').classList.toggle('nav-current',step===4);
  $('.top-nav [data-go]').classList.toggle('nav-current',step!==4);
  document.querySelectorAll('.flow-step').forEach(el=>{const current=Number(el.dataset.step)===activeStep;el.classList.toggle('active',current);el.setAttribute('aria-current',current?'step':'false')});
  const invalid=rows.filter(r=>issues(r).length).length, mismatch=rows.filter(qtyIssue).length;
  $('#summary').innerHTML=`<div class="metric"><span>전체 상품</span><strong>${rows.length}<small> 건</small></strong></div><div class="metric"><span>정보 확인 필요</span><strong class="attention">${invalid}<small> 건</small></strong></div><div class="metric"><span>수량 불일치</span><strong class="attention">${mismatch}<small> 건</small></strong></div><div class="metric"><span>예정 라벨</span><strong>${total().toLocaleString()}<small> 장</small></strong></div>`;
  let html='';
  if(editing!==null) {
    const r=productDraft ?? rows[editing];
    const pane=sourcePane(rows[editing]);
    html=head('상품 정보 수정','원본에서 확인한 값을 입력해 주세요. 저장 후 검증 결과가 갱신됩니다.',`${editing+1} / ${rows.length}`)+`<div class="${pane?'compare-edit':''}">${pane}<form id="edit-form"><div class="edit-grid">${fields.map(([key,label])=>`<div class="field ${['name','spec','caution'].includes(key)?'wide':''}"><label for="f-${key}">${label}</label><input id="f-${key}" name="${key}" value="${esc(r[key])}" ${['price_krw','invoice_qty','label_qty'].includes(key)?'inputmode="numeric"':''}></div>`).join('')}<div class="field"><label for="f-kc-required">KC 인증 대상 여부</label><select id="f-kc-required" name="kc_required"><option ${r.kc_required==='아니요'?'selected':''}>아니요</option><option ${r.kc_required==='예'?'selected':''}>예</option><option value="" ${!r.kc_required?'selected':''}>미확인</option></select></div></div><div class="bottom-actions"><button type="button" class="btn" id="cancel-edit">취소</button><button class="btn primary">변경 사항 저장</button>${rows.some((row,i)=>i!==editing&&needsReview(row))?'<button class="btn" id="next-error">저장 후 다음 오류</button>':''}</div></form></div>`;
  } else if(step===4){
    html=studioView();
  } else if(!rows.length && step!==0) {
    html=head(['','상품 정보 검토','수량 대조','라벨 생성'][step],'먼저 상품을 불러오세요. 샘플 PDF로도 시작할 수 있습니다.','상품 0건')
      +'<button class="btn primary" data-go="0">상품 불러오기로 이동</button>';
  } else if(step===0) {
    html=head('상품 불러오기','한 페이지에 상품 하나씩 담긴 PDF나 상품 정보 엑셀을 선택하세요. 스캔한 페이지는 OCR로 읽습니다.','PDF · 엑셀')+`<div class="source-card"><div class="source-icon">PDF</div><div><h3>PDF 파일을 여기에 끌어다 놓으세요</h3><p>최대 10개 / 파일당 20MB / 합계 40MB</p>${source?`<p>불러온 파일: ${esc(sources.length>1?`${sources.length}개`:source)}</p>`:''}</div><div class="actions"><button class="btn" id="reset" ${busy?'disabled':''}>샘플 PDF 불러오기</button><label class="btn primary upload-label" for="pdf-file">PDF 가져오기</label><input id="pdf-file" type="file" accept="application/pdf,.pdf" multiple ${busy?'disabled':''}><a class="btn" href="/api/sample.pdf">샘플 PDF 받기</a>${sources.length?`<button class="btn" id="show-source">${showSource!==null?'원본 닫기':'원본 미리보기'}</button>`:''}</div></div>${showSource!==null&&sources.length?`<div class="source-preview"><div><label>원본 PDF <select id="source-index">${sources.map(item=>`<option value="${item.index}" ${item.index===showSource?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label><a href="/api/source.pdf?index=${showSource}" target="_blank" rel="noopener">새 창으로 열기 ↗</a></div><iframe src="/api/source.pdf?index=${showSource}" title="저장된 원본 PDF 미리보기"></iframe></div>`:''}${excelCard()}<div class="hint">PDF에는 필드명이 필요합니다. 정해진 열 이름의 CSV 파일도 사용할 수 있습니다. <button class="row-link" id="template">CSV 양식 받기 ↓</button> <label class="row-link upload-label" for="csv-file">CSV 가져오기</label><input id="csv-file" type="file" accept=".csv,text/csv" ${busy?'disabled':''}></div><div class="table-title"><h3>불러온 상품</h3>${sortControl()}</div>${rows.length?table():'<div class="empty">PDF를 불러와 상품 정보를 추출해 보세요.</div>'}<div class="bottom-actions"><span></span><button class="btn primary" data-go="1" ${!rows.length||busy?'disabled':''}>정보 검토하기 →</button></div>`;
  } else if(step===1) {
    const review = rows.map((r,i)=>({r,i,items:[...issues(r),...(qtyIssue(r)?['인보이스와 라벨 수량을 확인하세요']:[])]})).filter(x=>x.items.length);
    html=head('상품 정보 검토','누락된 정보와 수량을 원본과 비교한 뒤 수정하세요.',review.length?`${review.length}개 상품 확인`:'확인 항목 없음')+`<div class="review-panel"><div class="review-heading"><div><span class="review-spark">✦</span><strong>LLM 1차 검수 시뮬레이션</strong><span class="review-demo">예시</span></div><span>${review.length}개 상품 확인 필요</span></div><p>실제 LLM 호출 없이 입력값과 수량 규칙으로 만든 예시입니다. 인증 유효성과 원본 내용은 담당자가 확인해야 합니다.</p>${review.length?`<div class="review-list">${review.map(({r,i,items})=>`<div class="review-item"><div><b>${esc(r.name || r.sku || '상품')}</b><small>${esc(r.sku)} / ${esc(items.join(', '))}</small></div><button class="row-link" data-edit="${i}">확인하고 수정 →</button></div>`).join('')}</div>`:'<div class="review-clear">입력값과 수량에 표시할 확인 항목이 없습니다. 실제 표시사항과 인증 유효성은 별도로 검토해 주세요.</div>'}</div><div class="table-title"><h3>상품 ${visibleRows().length}건</h3>${filterControl()}${sortControl()}</div>${table()}<div class="bottom-actions"><button class="btn" data-go="0">← 이전</button><button class="btn primary" data-go="2">수량 대조하기 →</button></div>`;
  } else if(step===2) {
    html=head('수량 대조','상품별 수량을 수정하면 일치 여부가 바로 반영됩니다.',mismatch?`${mismatch}건 불일치`:'수량 대조 완료')+`<div class="table-title"><h3>상품별 수량 ${visibleRows().length}건</h3>${filterControl()}${sortControl()}</div><div class="table-wrap"><table><thead><tr><th>상품 이미지</th><th>SKU / 상품명</th><th>인보이스 수량</th><th>라벨 수량</th><th>대조 결과</th><th></th></tr></thead><tbody>${visibleRows().map(({r,i})=>`<tr class="${qtyIssue(r)?'qty-mismatch':''}"><td>${productImage(r)}</td><td><span class="sku">${esc(r.sku)}</span><br><span>${esc(r.name)}</span></td><td>${qtyInput(r,i,'invoice_qty')}</td><td>${qtyInput(r,i,'label_qty')}</td><td><span class="status ${qtyIssue({...r,...quantityDrafts[i]})?'bad':'ok'}">${qtyIssue({...r,...quantityDrafts[i]})?'수량 확인 필요':quantityDrafts[i]?'일치 (저장 전)':'일치'}</span></td><td><button class="row-link" data-edit="${i}">수정 →</button></td></tr>`).join('')}</tbody></table></div><div class="actions qty-actions"><button class="btn" id="discard-qty" ${Object.keys(quantityDrafts).length?'':'disabled'}>수량 변경 취소</button><button id="save-qty" class="btn primary" ${Object.keys(quantityDrafts).length?'':'disabled'}>수량 변경 저장</button></div><div class="hint">인보이스 수량과 인쇄할 라벨 장수를 직접 입력합니다. 인보이스 파일 자동 추출과 발주 시스템은 연결되어 있지 않습니다.</div><div class="bottom-actions"><button class="btn" data-go="1">← 이전</button><button class="btn" data-go="3">라벨 생성으로 건너뛰기</button><button class="btn primary" data-go="4">템플릿 디자인 →</button></div>`;
  } else {
    html=`<div class="output-heading">
      <h2 tabindex="-1">라벨 생성</h2><div class="print-summary" role="status"></div>
      <div class="actions">
        <button class="btn" id="preflight"><span class="ui-icon" aria-hidden="true">&#xf8c4;</span>사전 검수</button>
        <button class="btn primary" id="print"><span class="ui-icon" aria-hidden="true">&#xf66a;</span>PDF 생성 및 다운로드</button>
      </div>
    </div>
    <div id="print-status" role="status"></div>
    ${pdfTargets()}
    <div class="bottom-actions"><button class="btn" data-go="4">← 템플릿 디자인</button><button class="btn" id="export">JSON 내보내기</button></div>`;
  }
  $('#stage').innerHTML=(message&&!studio?`<div class="notice" role="status">${esc(message)}</div>`:'')+html;
  filterTemplates();
  syncPrintButton();
  if(editing!==null) markFields($('#edit-form'));
  for(const table of document.querySelectorAll('.table-wrap table')){
    const labels=Array.from(table.tHead.rows[0].cells,cell=>cell.textContent);
    for(const row of table.tBodies[0].rows){
      for(const cell of row.cells) cell.dataset.label=labels[cell.cellIndex];
    }
  }
  if(filters[step]&&$('.table-wrap')&&!visibleRows().length)$('.table-wrap').innerHTML='<div class="empty">확인할 상품이 없습니다.</div>';
  if(busy) $('#stage').querySelectorAll('button,input,select,textarea').forEach(control=>control.disabled=true);
  if(studio)studioMounted(keep);
}
function labelCard(r,i) {
  const layout=r.layout || settings, draft=drafts[i]||{}, hasDraft=!!drafts[i];
  const value=k=>esc(Object.hasOwn(draft,k)?draft[k]:r[k]);
  const textField=(key,title)=>`<label class="label-edit-field"><span>${esc(title)}</span><input data-text="${key}" data-index="${i}" value="${value(key)}" aria-label="${esc(r.name)} ${esc(title)}" ${busy?'disabled':''}></label>`;
  const entry=(item)=>item.key==='empty'?'<span class="label-empty">빈 셀</span>':item.key==='static'?`<div class="label-static"><span>고정 문구</span><strong>${esc((item.label||'')+(item.text||''))}</strong></div>`:textField(item.key,item.label?`${templateFieldNames[item.key]} / ${item.label}`:templateFieldNames[item.key]);
  let fields;
  if(layout.grid){const grid=layout.grid;fields=`<div class="label-edit label-edit-template-grid" style="grid-template-columns:${grid.cols.map(n=>'minmax(0,'+n+'fr)').join(' ')};grid-template-rows:${grid.rows.map(n=>'minmax(62px,'+n+'fr)').join(' ')}">${grid.cells.map(c=>`<div class="label-template-cell" style="grid-row:${c.row+1} / span ${c.row_span};grid-column:${c.col+1} / span ${c.col_span}">${entry(c)}</div>`).join('')}</div>`;}
  else if(layout.elements){const list=[...layout.elements].sort((a,b)=>a.y-b.y||a.x-b.x);fields=`<div class="label-edit label-edit-template-free">${list.map(entry).join('')}</div>`;}
  else fields=`<div class="label-edit">${textField('name','상품명')}${textField('spec','규격 / 재질')}${textField('origin','원산지')}${textField('age','사용 연령')}${r.kc_required==='예'?textField('kc','KC 번호'):''}${textField('caution','주의')}${textField('price_krw','가격 (원)')}${textField('sku','SKU')}</div>`;
  const missing=missingFields(r);
  return `<article class="label-card" aria-label="${esc(r.name)} 상세 편집"><div class="label-card-body">${missing.length?`<p class="needs-check">라벨에 표시되지 않는 항목: ${missing.map(k=>templateFieldNames[k]).join(', ')}</p>`:''}<button class="row-link" data-edit="${i}">상품 정보 수정</button><label class="template-apply"><span><span class="ui-icon" aria-hidden="true">&#xfbd1;</span>업체 템플릿</span> <select data-apply-template="${i}" ${busy||(!templates.length&&!r.layout)?'disabled':''}><option value="">${templates.length?'선택해 구성 적용':'저장된 템플릿 없음'}</option>${r.layout?'<option value="default">기본 라벨로 복원</option>':''}${templates.map(t=>`<option value="${t.id}">${esc(t.vendor)} / ${esc(t.name)}</option>`).join('')}</select></label><p class="applied-template">적용 중인 양식: ${templateSummary(r)}</p><div class="label-controls">${[['width','가로 (mm)',40,190,0.1],['height','세로 (mm)',25,130,0.1],['font_size','글자 (pt)',1,18,0.1]].map(([key,title,min,max,step])=>`<div class="field"><label for="layout-${i}-${key}">${title}</label><input id="layout-${i}-${key}" data-layout="${key}" data-index="${i}" type="number" min="${min}" max="${max}" step="${step}" value="${layout[key]}" ${busy?'disabled':''}></div>`).join('')}</div><div class="label-preview-wrap"><span>라벨 텍스트 수정${layout.grid?' / 격자 구성':layout.elements?' / 자유 배치 구성':''}</span>${fields}<div class="label-actions"><button class="btn" data-save-text="${i}" ${!hasDraft||busy?'disabled':''}>텍스트 저장</button><button class="btn" data-pdf-preview="${i}" ${hasDraft||busy?'disabled':''}>${previewIndex===i&&previewUrl?'PDF 미리보기 닫기':'PDF 미리보기'}</button><span data-draft-status="${i}">${hasDraft?'저장하지 않은 변경 사항':''}</span></div>${previewIndex===i&&previewUrl?`<div class="generated-preview"><div><strong>생성된 PDF 미리보기</strong><a href="${previewUrl}" target="_blank" rel="noopener">새 창으로 열기 ↗</a></div><iframe src="${previewUrl}" title="${esc(r.name)} 라벨 PDF 미리보기"></iframe><small>미리보기는 한 장입니다. 실제 PDF에는 지정된 수량이 들어갑니다.</small></div>`:''}</div></div></article>`;
}
function parseCSV(text) {
  const result=[]; let row=[],cell='',quoted=false,closed=false;
  text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++){const c=text[i]; if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"'){quoted=false;closed=true;}else cell+=c;}else if(c==='"'){if(cell||closed)throw Error('따옴표 형식이 올바르지 않습니다.');quoted=true;}else if(c===','){row.push(cell);cell='';closed=false;}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))result.push(row);row=[];cell='';closed=false;}else {if(closed)throw Error('따옴표 뒤에는 쉼표 또는 줄바꿈이 필요합니다.');cell+=c;}}
  if(quoted)throw Error('닫히지 않은 따옴표가 있습니다.'); if(cell||row.length){row.push(cell);result.push(row);} return result;
}
function renderGridAction(trigger) {
  const selector=trigger.dataset.gridAdd!==undefined?`[data-grid-add="${trigger.dataset.gridAdd}"]`:trigger.dataset.gridRemove!==undefined?`[data-grid-remove="${trigger.dataset.gridRemove}"]`:'#'+trigger.id;
  render();
  const replacement=document.querySelector(selector);
  (replacement&&!replacement.disabled?replacement:document.querySelector(`[data-grid-cell="${gridSelection[0]}"]`))?.focus({preventScroll:true});
}
function moveBlock(from,to) {
  if(from===to)return;
  const arranged=reorderBlocks(templateDraft.elements,from,to,Number(templateDraft.width),Number(templateDraft.height));
  if(!arranged){message='현재 크기에서 블록이 겹치지 않도록 순서를 바꿀 수 없습니다. 블록 크기나 라벨 크기를 조정해 주세요.';}
  else{previousBlocks=structuredClone(templateDraft.elements);templateDraft.elements=arranged;templateDirty=true;message='항목 순서를 변경했습니다. 저장하면 템플릿에 반영됩니다.';}
  templateOpen=true;render();
  if(arranged){freeSelection=to;document.querySelector(`[data-move-block="${to}"]`)?.focus();}
}
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  const zone=e.target.closest('.source-card,.excel-card');
  e.dataTransfer.dropEffect=zone&&!busy?'copy':'none';
  if(zone&&!busy)zone.classList.add('drag-active');
});
document.addEventListener('dragleave',e=>{
  const zone=e.target.closest('.source-card,.excel-card');
  if(zone&&!zone.contains(e.relatedTarget))zone.classList.remove('drag-active');
});
document.addEventListener('drop',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  const zone=e.target.closest('.source-card,.excel-card');
  if(!zone)return;
  zone.classList.remove('drag-active');
  const dropped=Array.from(e.dataTransfer.files);
  if(busy)return;
  if(dropped.length===1&&/\.(xlsx|xlsm|xls)$/i.test(dropped[0].name))readExcel(dropped[0]);
  else importPDF(dropped);
});
let draggedBlock=null;
document.addEventListener('dragstart',e=>{const handle=e.target.closest('[data-drag-block]');if(!handle)return;draggedBlock=Number(handle.dataset.dragBlock);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(draggedBlock));handle.closest('[data-block-row]')?.classList.add('dragging-block');});
document.addEventListener('dragover',e=>{if(draggedBlock===null)return;const row=e.target.closest('[data-block-row]');if(!row)return;e.preventDefault();e.dataTransfer.dropEffect='move';document.querySelectorAll('.block-drop-target').forEach(x=>x.classList.remove('block-drop-target'));row.classList.add('block-drop-target');});
document.addEventListener('dragleave',e=>{const row=e.target.closest('[data-block-row]');if(row&&!row.contains(e.relatedTarget))row.classList.remove('block-drop-target');});
document.addEventListener('drop',e=>{if(draggedBlock===null)return;const row=e.target.closest('[data-block-row]');if(!row)return;e.preventDefault();const from=draggedBlock;draggedBlock=null;moveBlock(from,Number(row.dataset.blockRow));});
document.addEventListener('dragend',()=>{draggedBlock=null;document.querySelectorAll('.block-drop-target,.dragging-block').forEach(x=>x.classList.remove('block-drop-target','dragging-block'));});
async function saveQuantities(leaving=false){
  if(!Object.keys(quantityDrafts).length)return true;
  if(leaving&&!await showNotice('변경한 수량을 저장하고 이동할까요?',true))return false;
  if(Object.values(quantityDrafts).some(draft=>Object.values(draft).some(n=>!integer(n)||Number(n)<1))){
    await showNotice('수량은 1 이상의 정수로 입력하세요.');
    return false;
  }
  if(!await persist(rows.map((r,i)=>({...r,...quantityDrafts[i]}))))return false;
  quantityDrafts={};
  clearPreview();
  render();
  return true;
}

async function navigate(next){
  if(busy||$('#workspace-dialog').open)return false;
  if(editing!==null&&!await leaveProduct())return false;
  if(!await saveQuantities(true))return false;
  if(step===4&&!templateDirty)templateOpen=false;
  if(next===4)templateOpen=true;
  if(next===4||message.startsWith('PDF 분석 완료:'))message='';
  step=next;
  if(currentStep()!==step)history.pushState(null,'',routes[step]);
  render();
  $('#stage h2').focus();
  return true;
}
window.addEventListener('popstate',async()=>{
  const next=currentStep();
  if(next!==step&&!await navigate(next))history.pushState(null,'',routes[step]);
});
document.addEventListener('click', async e=>{
  if(e.target.hasAttribute('data-affected')){
    const button=e.target, list=document.getElementById(button.getAttribute('aria-controls'));
    list.hidden=!list.hidden;
    button.setAttribute('aria-expanded',String(!list.hidden));
    button.textContent=`상품 ${list.childElementCount}개 ${list.hidden?'보기':'접기'}`;
    return;
  }
  if(e.target.hasAttribute('data-jump')){
    const target=document.querySelector(`[data-detail="${e.target.dataset.jump}"]`);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
    return;
  }
  const detail=e.target.closest('[data-detail]');
  if(detail&&!busy){
    const i=Number(detail.dataset.detail);
    const panel=$('#label-detail-'+i);
    const opening=!openDetails.has(i);
    if(opening){
      openDetails.add(i);
      panel.innerHTML=labelCard(rows[i],i);
    }else{
      openDetails.delete(i);
      if(previewIndex===i)clearPreview();
      panel.replaceChildren();
    }
    panel.hidden=!opening;
    detail.setAttribute('aria-expanded',String(opening));
    detail.textContent=opening?'접기':'상세 편집';
    if(opening&&detail.getBoundingClientRect().bottom>innerHeight-240){
      detail.closest('.pdf-target').scrollIntoView({block:'start',inline:'nearest'});
    }
    return;
  }
  if(e.target.id==='discard-qty'&&!busy){
    if(!Object.keys(quantityDrafts).length||await showNotice('저장하지 않은 수량 변경을 취소할까요?',true)){quantityDrafts={};render();}
    return;
  }
  const nav=e.target.closest('[data-step],[data-go],#open-templates');
  if(nav){
    e.preventDefault();
    await navigate(nav.id==='open-templates'?4:Number(nav.dataset.step??nav.dataset.go));
    return;
  }
  if(e.target.id==='save-qty'){if(!busy)await saveQuantities();return;}
  if(!busy&&e.target.closest('[data-edit]')&&!await saveQuantities(true))return;
  const edit=e.target.closest('[data-edit]');
  if(edit&&!busy){
    const i=Number(edit.dataset.edit);
    if(drafts[i]){await showNotice('이 상품의 라벨 텍스트를 먼저 저장하세요.');return;}
    openEditor(i);return;
  }
  const move=e.target.closest('[data-move-block]');if(move&&!busy){const from=Number(move.dataset.moveBlock);moveBlock(from,from+Number(move.dataset.direction));return;}
  if(e.target.id==='show-source'){showSource=showSource===null?0:null;render();}
  const save=e.target.closest('[data-save-text]');if(save&&!busy){const i=Number(save.dataset.saveText);const next=rows.map((r,index)=>index===i?{...r,...drafts[i]}:r);if(await persist(next)){delete drafts[i];clearPreview();render();}return;}
  const preview=e.target.closest('[data-pdf-preview]');if(preview&&!busy){const i=Number(preview.dataset.pdfPreview);if(previewIndex===i&&previewUrl){clearPreview();render();}else await showPdfPreview(i);return;}
  const gridCell=e.target.closest('[data-grid-cell]');if(gridCell){if(suppressGridClick)return;const i=Number(gridCell.dataset.gridCell);gridSelection=e.shiftKey?selectGridRange(templateDraft.grid,gridSelection[0],i):(e.ctrlKey||e.metaKey)?(gridSelection.includes(i)&&gridSelection.length>1?gridSelection.filter(n=>n!==i):[...gridSelection,i]):[i];
    templateOpen=true;render();document.querySelector(`[data-grid-cell="${i}"]`)?.focus();return;}
  const gridAdd=e.target.closest('[data-grid-add]'),gridRemove=e.target.closest('[data-grid-remove]');
  const gridMerge=e.target.closest('#grid-merge,[data-grid-merge]'),gridSplit=e.target.closest('#grid-split,[data-grid-split]');
  if(gridAdd||gridRemove||gridMerge||gridSplit){
    try{let grid=templateDraft.grid;const previous=grid.cells[gridSelection[0]];if(gridAdd)grid=addGridAxis(grid,gridAdd.dataset.gridAdd);else if(gridRemove)grid=removeGridAxis(grid,gridRemove.dataset.gridRemove);else if(gridMerge)grid=mergeGridCells(grid,gridSelection);else grid=splitGridCell(grid,gridSelection[0]);templateDraft.grid=grid;templateDraft.width=Math.round(grid.cols.reduce((a,b)=>a+b,0)*10)/10;templateDraft.height=Math.round(grid.rows.reduce((a,b)=>a+b,0)*10)/10;const selected=previous?grid.cells.findIndex(c=>c.row<=previous.row&&c.col<=previous.col&&c.row+c.row_span>previous.row&&c.col+c.col_span>previous.col):-1;gridSelection=[selected<0?0:selected];templateDirty=true;message='';}catch(err){await showNotice(err.message);return;}templateOpen=true;renderGridAction(gridAdd||gridRemove||gridMerge||gridSplit);return;
  }
  const editTemplate=e.target.closest('[data-edit-template],[data-copy-template]');if(editTemplate&&!busy){if(templateDirty&&!(await showNotice('작성 중인 템플릿을 변경할까요?',true)))return;templateEditing=templates.find(t=>t.id===Number(editTemplate.dataset.editTemplate??editTemplate.dataset.copyTemplate));templateDraft={vendor:templateEditing.vendor,name:templateEditing.name,...structuredClone(templateEditing.layout),elements:structuredClone(templateEditing.layout.elements||defaultElements(templateEditing.layout.width,templateEditing.layout.height)),grid:structuredClone(templateEditing.layout.grid||createGrid(templateEditing.layout.width,templateEditing.layout.height))};templateMode=templateEditing.layout.grid?'grid':'free';if(templateMode==='grid'){const w=Math.round(Number(templateDraft.width)*10)/10,h=Math.round(Number(templateDraft.height)*10)/10;templateDraft.width=w;templateDraft.height=h;templateDraft.grid=scaleGridAxis(scaleGridAxis(templateDraft.grid,'cols',w),'rows',h);}gridSelection=[0];templateDirty=false;previousBlocks=null;templateOpen=true;
    if(editTemplate.dataset.copyTemplate){
      templateEditing=null;templateDraft.name=templateDraft.name.slice(0,96)+' 복사본';templateDirty=true;
    }
    studioReset();message='';render();$('#tpl-name').focus();return;}
  if(e.target.closest('#stack-elements')){const w=Number(templateDraft.width),h=Number(templateDraft.height),sorted=templateDraft.elements.map((e,i)=>({e,i})).sort((a,b)=>Number(a.e.y)-Number(b.e.y)||Number(a.e.x)-Number(b.e.x)),total=sorted.reduce((sum,v)=>sum+Number(v.e.height),0);if(!Number.isFinite(total)||!Number.isFinite(w)||!Number.isFinite(h)||w<40||h<25||total>h-6){message='블록의 높이 합이 라벨을 벗어납니다. 라벨을 키우거나 블록 높이를 줄여 주세요.';}else{previousBlocks=structuredClone(templateDraft.elements);let y=3;for(const {e} of sorted){e.x=3;e.y=Math.round(y*10)/10;e.width=w-6;y+=Number(e.height);}templateDirty=true;message='블록을 세로로 정렬했습니다. 저장하면 템플릿에 반영됩니다.';}templateOpen=true;render();return;}
  if(e.target.closest('#undo-arrange')&&previousBlocks){templateDraft.elements=previousBlocks;previousBlocks=null;templateDirty=true;message='정렬 전 위치로 되돌렸습니다.';templateOpen=true;render();return;}
  if(e.target.closest('#add-element')){addFreeElement('static');return;}
  const remove=e.target.closest('[data-remove-element]');if(remove){removeFreeElement(Number(remove.dataset.removeElement));return;}
  if(e.target.closest('#new-template')){if(templateDirty&&!(await showNotice('작성 중인 템플릿을 지울까요?',true)))return;templateEditing=null;templateDraft=emptyTemplate();templateMode='grid';gridSelection=[0];previousBlocks=null;templateDirty=false;studioReset();message='';render();$('#tpl-vendor').focus();return;}
  if(e.target.id==='cancel-edit'&&!busy&&await leaveProduct())render();
  if(e.target.id==='reset'&&!busy){try{const response=await api('/api/sample.pdf');const blob=await response.blob();await importPDF([new File([blob],'sample_master.pdf',{type:'application/pdf'})]);}catch(err){message=err.message;render();}}
  if(e.target.id==='template')download('label_template.csv','\ufeff'+[...keys,'kc_required'].join(',')+'\n'+samples[0].map(v=>`"${String(v).replaceAll('"','""')}"`).join(',')+',아니요\n','text/csv;charset=utf-8');
  if(e.target.id==='export')download('extracted_labels.json',JSON.stringify(rows,null,2),'application/json');
  if(e.target.id==='batch-apply'&&!busy){
    await applyTemplate(selectedProducts().map(({i})=>i),$('#batch-template').value);
    return;
  }
  if(['print','preflight'].includes(e.target.id)&&!e.target.disabled&&!busy){
    const warnings=syncPrintButton();
    if($('#print').disabled)return;
    const checkOnly=e.target.id==='preflight';
    if(!checkOnly&&warnings.length&&!await showNotice(warnings.join('\n')+'\n이 항목을 제외하고 출력할까요?',true))return;
    const picked=selectedProducts().map(({r,i})=>({i,base:pdfFileBase(pdfName(i))||pdfFileBase(r.sku)||'label'}));
    if(!picked.length){message='PDF로 만들 상품을 선택하세요.';render();return;}
    const used=new Set();
    for(const item of picked){
      let name=item.base, suffix=2;
      while(used.has(name.toLowerCase())) name=`${item.base} (${suffix++})`;
      used.add(name.toLowerCase());
      item.file=name+'.pdf';
    }
    busy=true;message='선택한 라벨의 인쇄 영역을 검사하고 있습니다.';render();let done=0;
    try{
      const result=await (await api('/api/preflight',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({revision,rows,settings,indices:picked.map(p=>p.i)})})).json();
      if(result.errors.length)throw Error(result.errors.join('\n'));
      if(checkOnly){
        message=[`${picked.length}개 상품, ${result.count}장 검수 완료. 글자 넘침이 없습니다.`,...warnings].join('\n');
        await showNotice(message);
        return;
      }
      for(const item of picked){message=`PDF를 생성하고 있습니다. (${done+1}/${picked.length}) ${rows[item.i].name}`;render();const response=await api('/api/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,rows,settings,index:item.i})});const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=item.file;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);done++;if(done<picked.length)await new Promise(r=>setTimeout(r,400));}message=`인쇄용 PDF ${done}개를 생성했습니다.`;}catch(err){message=(done?`PDF ${done}개를 생성한 뒤 중단했습니다: `:'')+err.message;await showNotice(message);}finally{busy=false;render();}
  }

});
document.addEventListener('submit',async e=>{if(e.target.id==='template-form'){e.preventDefault();if(busy)return;busy=true;render();try{const layout={width:Number(templateDraft.width),height:Number(templateDraft.height),font_size:Number(templateDraft.font_size),...(templateMode==='grid'?{grid:templateDraft.grid}:{elements:templateDraft.elements.map(e=>({...e,x:Number(e.x),y:Number(e.y),width:Number(e.width),height:Number(e.height)}))})};const body={vendor:templateDraft.vendor.trim(),name:templateDraft.name.trim(),layout,...(templateEditing?{revision:templateEditing.revision}:{})};const saved=await(await api(templateEditing?'/api/templates/'+templateEditing.id:'/api/templates',{method:templateEditing?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();templates=[...templates.filter(t=>t.id!==saved.id),saved].sort((a,b)=>a.vendor.localeCompare(b.vendor,'ko')||a.name.localeCompare(b.name,'ko')||a.id-b.id);templateEditing=saved;previousBlocks=null;templateDirty=false;templateSearch='';message=`${saved.vendor} / ${saved.name} 템플릿을 저장했습니다.`;}catch(err){message=err.message;}finally{busy=false;templateOpen=true;render();}return;}if(e.target.id!=='edit-form')return;e.preventDefault();if(busy)return;const form=new FormData(e.target);const updated={...rows[editing],...Object.fromEntries([...keys,'kc_required'].map(k=>[k,String(form.get(k)??'').trim()]))};const next=rows.map((r,i)=>i===editing?updated:r);if(await persist(next)){clearPreview();const last=editing;
  editing=null;productDraft=null;
  if(e.submitter?.id==='next-error'){
    const list=sortedRows(), pos=list.findIndex(item=>item.i===last);
    const nextError=[...list.slice(pos+1),...list.slice(0,pos)].find(({r})=>needsReview(r));
    if(nextError&&!drafts[nextError.i]){openEditor(nextError.i);return;}
    if(nextError)message='다음 상품의 라벨 텍스트를 먼저 저장하세요.';
  }
  render();}});
let dragging=null, gridGesture=null, suppressGridClick=false;
document.addEventListener('pointerdown',e=>{
  const boundary=e.target.closest('[data-grid-boundary]');
  if(boundary){const preview=boundary.closest('.grid-preview'),axis=boundary.dataset.gridBoundary,index=Number(boundary.dataset.boundaryIndex);gridGesture={kind:'boundary',target:boundary,axis,index,outer:boundary.dataset.gridOuter==='true',startX:e.clientX,startY:e.clientY,rect:preview.getBoundingClientRect(),original:structuredClone(templateDraft.grid),moved:false};boundary.setPointerCapture(e.pointerId);e.preventDefault();return;}
  const cell=e.target.closest('[data-grid-cell]');if(cell){gridGesture={kind:'selection',target:cell,start:Number(cell.dataset.gridCell),startX:e.clientX,startY:e.clientY,rect:cell.closest('.grid-preview').getBoundingClientRect(),moved:false};cell.setPointerCapture(e.pointerId);}
});
document.addEventListener('pointermove',e=>{
  if(!gridGesture)return;
  if(gridGesture.kind==='selection'){
    if(Math.hypot(e.clientX-gridGesture.startX,e.clientY-gridGesture.startY)<4&&!gridGesture.moved)return;
    gridGesture.moved=true;const end=gridIndexAtPoint(templateDraft.grid,gridGesture.rect,e.clientX,e.clientY);gridSelection=selectGridRange(templateDraft.grid,gridGesture.start,end);paintGridSelection();return;
  }
  const {axis,index,outer,original,rect,startX,startY}=gridGesture,total=original[axis].reduce((a,b)=>a+b,0),delta=axis==='cols'?(e.clientX-startX)*total/rect.width:(e.clientY-startY)*total/rect.height;
  try{
    if(outer){const minimum=Math.max(axis==='cols'?40:25,total-original[axis].at(-1)+4),maximum=axis==='cols'?190:130,target=Math.max(minimum,Math.min(maximum,Math.round((total+delta)*10)/10));templateDraft.grid=resizeGridOuter(original,axis,target);}
    else{const pair=original[axis][index]+original[axis][index+1],target=Math.max(4,Math.min(pair-4,Math.round((original[axis][index]+delta)*10)/10));templateDraft.grid=resizeGridAxis(original,axis,index,target);}
    gridGesture.moved=Math.abs(delta)>0.01;templateDirty ||= gridGesture.moved;paintGridSizes();
  }catch{}

});
document.addEventListener('pointerup',()=>{if(!gridGesture)return;const gesture=gridGesture;gridGesture=null;if(gesture.moved){suppressGridClick=true;templateOpen=true;render();setTimeout(()=>{suppressGridClick=false;},0);}});
document.addEventListener('pointercancel',()=>{if(gridGesture?.kind==='boundary')templateDraft.grid=gridGesture.original;gridGesture=null;paintGridSizes();paintGridSelection();});
document.addEventListener('keydown',e=>{const handle=e.target.closest('[data-grid-boundary]');if(!handle)return;const axis=handle.dataset.gridBoundary,back=axis==='cols'?'ArrowLeft':'ArrowUp',forward=axis==='cols'?'ArrowRight':'ArrowDown';if(e.key!==back&&e.key!==forward)return;e.preventDefault();const i=Number(handle.dataset.boundaryIndex),value=templateDraft.grid[axis][i]+(e.key===forward?0.1:-0.1);try{if(handle.dataset.gridOuter==='true'){const total=templateDraft.grid[axis].reduce((a,b)=>a+b,0);templateDraft.grid=resizeGridOuter(templateDraft.grid,axis,total+(e.key===forward?0.1:-0.1));}else templateDraft.grid=resizeGridAxis(templateDraft.grid,axis,i,value);templateDirty=true;paintGridSizes();}catch{}});
document.addEventListener('pointerdown',e=>{const button=e.target.closest('[data-drag-element]');if(!button||e.target.closest('[data-resize]')||e.button!==0)return;const i=Number(button.dataset.dragElement),item=templateDraft.elements[i],canvas=button.closest('.template-canvas'),box=canvas.getBoundingClientRect();dragging={button,canvas,box,i,startX:e.clientX,startY:e.clientY,x:Number(item.x),y:Number(item.y),moved:false};button.setPointerCapture(e.pointerId);e.preventDefault();});
document.addEventListener('pointermove',e=>{if(!dragging)return;const {button,box,i,startX,startY,x,y}=dragging,item=templateDraft.elements[i],w=Number(templateDraft.width),h=Number(templateDraft.height);const position=snapBlock(templateDraft.elements,i,x+(e.clientX-startX)*w/box.width,y+(e.clientY-startY)*h/box.height,w,h);if(!position)return;if(position.x!==item.x||position.y!==item.y)dragging.moved=true;item.x=position.x;item.y=position.y;studioGuides(i);button.style.left=(item.x/w*100)+'%';button.style.top=(item.y/h*100)+'%';for(const key of ['x','y']){const input=document.querySelector(`[data-element="${key}"][data-element-index="${i}"]`);if(input)input.value=item[key];}templateDirty=true;});
document.addEventListener('pointerup',()=>{if(!dragging)return;const {i}=dragging;dragging=null;freeSelection=i;render();document.querySelector(`[data-drag-element="${i}"]`)?.focus({preventScroll:true});});
document.addEventListener('pointercancel',()=>{if(dragging){dragging=null;render();}});
document.addEventListener('input',e=>{
  if(e.target.id==='template-search'){templateSearch=e.target.value;filterTemplates();return;}
  if(e.target.dataset.qty){
    const i=Number(e.target.dataset.index);
    const draft=quantityDrafts[i]??={};
    draft[e.target.dataset.qty]=e.target.value.trim();
    const status=e.target.closest('tr').querySelector('.status');
    const bad=qtyIssue({...rows[i],...draft});
    status.textContent=bad?'수량 확인 필요':'일치 (저장 전)';
    status.className='status '+(bad?'bad':'ok');
    $('#save-qty').disabled=$('#discard-qty').disabled=false;
    return;
  }
  if(e.target.form?.id==='edit-form'){
    markFields(e.target.form);
    productDraft=Object.fromEntries(new FormData(e.target.form));
    return;
  }
  if(e.target.dataset.pdfName!==undefined){pdfNames[Number(e.target.dataset.pdfName)]=e.target.value;return;}if(e.target.closest('#template-form')){studioInput(e.target);return;}if(!e.target.dataset.text)return;const i=Number(e.target.dataset.index),key=e.target.dataset.text;if(previewIndex===i){clearPreview();e.target.closest('.label-card').querySelector('.generated-preview')?.remove();}drafts[i]={...(drafts[i]||{}),[key]:e.target.value};const card=e.target.closest('.label-card');card.querySelectorAll(`[data-text="${key}"][data-index="${i}"]`).forEach(input=>{if(input!==e.target)input.value=e.target.value;});document.querySelector(`[data-unsaved="${i}"]`).hidden=false;card.querySelector('[data-save-text]').disabled=false;card.querySelector('[data-pdf-preview]').disabled=true;card.querySelector('[data-draft-status]').textContent='저장하지 않은 변경 사항';syncPrintButton();});
window.addEventListener('beforeunload',e=>{if(Object.keys(quantityDrafts).length||productChanged()||Object.keys(drafts).length||templateDirty){e.preventDefault();e.returnValue='';}});
document.addEventListener('change',async e=>{
  if(e.target.id==='source-index'){showSource=Number(e.target.value);render();return;}
  if(e.target.name==='template_mode'){if(templateEditing&&e.target.value!==(templateEditing.layout.grid?'grid':'free')&&!(await showNotice('저장하면 기존 템플릿 구성이 선택한 방식으로 교체됩니다. 계속할까요?',true))){render();return;}try{if(e.target.value==='grid'){templateDraft.grid=scaleGridAxis(templateDraft.grid,'cols',Number(templateDraft.width));templateDraft.grid=scaleGridAxis(templateDraft.grid,'rows',Number(templateDraft.height));}templateMode=e.target.value;templateDirty=true;gridSelection=[0];message='';}catch(err){message=err.message;}templateOpen=true;render();return;}
  if(e.target.dataset.gridField==='key'){const cell=templateDraft.grid.cells[gridSelection[0]];if(e.target.value==='empty'&&cell.key!=='empty'&&!(await showNotice('셀의 내용을 비울까요?',true))){e.target.value=cell.key;return;}applyFieldKey(cell,e.target.value);templateDirty=true;templateOpen=true;render();document.querySelector('[data-grid-field="key"]')?.focus();return;}
  if(e.target.dataset.gridAxis!==undefined){try{templateDraft.grid=resizeGridAxis(templateDraft.grid,e.target.dataset.gridAxis,Number(e.target.dataset.gridAxisIndex),Number(e.target.value));templateDirty=true;message='';}catch(err){message=err.message;}templateOpen=true;render();return;}
  if(e.target.closest('#template-form')&&templateMode==='grid'&&(e.target.name==='width'||e.target.name==='height')){const axis=e.target.name==='width'?'cols':'rows';try{const rounded=Math.round(Number(e.target.value)*10)/10;templateDraft.grid=scaleGridAxis(templateDraft.grid,axis,rounded);templateDraft[e.target.name]=rounded;message='';}catch(err){templateDraft[e.target.name]=templateDraft.grid[axis].reduce((a,b)=>a+b,0);message=err.message;}templateOpen=true;render();return;}

  if(e.target.dataset.applyTemplate!==undefined&&e.target.value){await applyTemplate([Number(e.target.dataset.applyTemplate)],e.target.value);return;}
  if(e.target.id==='batch-template'){syncPrintButton();return;}
  if(e.target.id==='pdf-pick-all'){rows.forEach((_,i)=>{pdfPick[i]=e.target.checked;});document.querySelectorAll('[data-pdf-pick]').forEach(box=>{box.checked=e.target.checked;});document.querySelectorAll('[data-pdf-name]').forEach(input=>{input.disabled=!e.target.checked;});syncPrintButton();return;}
  if(e.target.dataset.pdfPick!==undefined){const i=Number(e.target.dataset.pdfPick);pdfPick[i]=e.target.checked;const name=document.querySelector(`[data-pdf-name="${i}"]`);if(name)name.disabled=!e.target.checked;const all=$('#pdf-pick-all');if(all)all.checked=rows.every((_,n)=>pdfPicked(n));syncPrintButton();return;}
  if(e.target.id==='issues-only'){filters[step]=e.target.checked;render();return;}
  if(e.target.id==='sort-by'){sortBy=e.target.value;render();return;}
  if(e.target.id==='pdf-file'&&e.target.files.length){
    const files=Array.from(e.target.files);
    e.target.value='';
    await importPDF(files);
  }
  if(e.target.id==='csv-file'&&e.target.files[0]){try{const file=e.target.files[0];if(file.size>1024*1024)throw Error('CSV 파일은 1MB 이하여야 합니다.');const parsed=parseCSV(await file.text());const headers=parsed.shift()?.map(x=>x.trim());const required=[...keys,'kc_required'];if(!headers||required.some(k=>!headers.includes(k))||new Set(headers).size!==headers.length)throw Error('CSV 열 이름을 확인해 주세요.');if(!parsed.length||parsed.length>200||parsed.some(r=>r.length!==headers.length))throw Error('CSV 행과 열을 확인해 주세요. 상품은 1~200개여야 합니다.');if(rows.length&&!(await showNotice('현재 작업을 CSV 데이터로 교체할까요?',true))){render();return;}const next=parsed.map(r=>({...Object.fromEntries(required.map(k=>[k,(r[headers.indexOf(k)]||'').trim()])),image:''}));if(await persist(next,settings,true)){drafts={};openDetails.clear();pdfPick={};pdfNames={};showSource=null;clearPreview();render();}}catch(err){message=err.message;render();}}
  if(e.target.dataset.layout){const key=e.target.dataset.layout, i=Number(e.target.dataset.index), n=Math.round(Number(e.target.value)*10)/10;const bounds={width:[40,190],height:[25,130],font_size:[1,18]};if(!Number.isFinite(n)||n<bounds[key][0]||n>bounds[key][1]){message=`${rows[i].name}의 ${e.target.previousElementSibling.textContent} 범위를 확인하세요.`;render();}else{try{const layout={...(rows[i].layout||settings),[key]:n};if(layout.grid&&(key==='width'||key==='height'))layout.grid=scaleGridAxis(layout.grid,key==='width'?'cols':'rows',n);const next=rows.map((r,index)=>index===i?{...r,layout}:r);if(await persist(next)){clearPreview();render();}}catch(err){message=err.message;render();}}}

});
document.addEventListener('toggle',e=>{if(e.target.isConnected&&e.target.classList.contains('template-manager'))templateOpen=e.target.open;},true);
(async()=>{try{const [data,list]=await Promise.all([api('/api/workspace').then(r=>r.json()),api('/api/templates').then(r=>r.json())]);rows=data.rows;revision=data.revision;source=data.source_name||'';sources=data.sources||[];settings=data.settings||settings;templates=list;}catch(err){message=err.message;}render();})();
