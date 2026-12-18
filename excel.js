'use strict';
// Step 01: import products from an .xlsx file. The server suggests a column mapping; the user confirms it here.

const excelState={result:null,file:null,mapping:[],error:'',loading:false};
const excelFieldNames=Object.fromEntries([...fields,['kc_required','KC 대상 여부']]);
const excelFieldOrder=[...keys,'kc_required'];

function excelCard(){
  const s=excelState;
  return `<div class="excel-card" aria-busy="${s.loading}">
    <div class="excel-icon" aria-hidden="true">XLSX</div>
    <div><h3>엑셀로 상품 정보 가져오기</h3><p>열 제목을 찾아 상품 항목에 맞춥니다. 가져오기 전에 열 매핑을 확인하고 고칠 수 있습니다. .xlsx, 10MB, 상품 200개까지.</p>
      ${s.error?`<p class="excel-error" role="alert">${esc(s.error)}</p>`:''}</div>
    <div class="actions"><button class="btn" id="excel-sample" ${busy||s.loading?'disabled':''}>샘플 엑셀 불러오기</button><label class="btn primary upload-label" for="excel-file">${s.loading?'엑셀 읽는 중':'엑셀 가져오기'}</label><input id="excel-file" type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${busy||s.loading?'disabled':''}><a class="btn" href="/api/sample.xlsx">샘플 엑셀 받기</a></div>
  </div>${s.result?excelPanel():''}`;
}
const normNumber=v=>{const t=String(v).replace(/[,\s원₩]/g,'');return /^\d+(\.0+)?$/.test(t)?String(Math.round(Number(t))):String(v);};
function normKc(v){
  const t=String(v).trim().toLowerCase();
  if(/^(y|yes|o|예|네|대상|필요|해당|true|1)$/.test(t))return '예';
  if(/^(n|no|x|아니요|아니오|비대상|불필요|해당없음|미대상|false|0|-)$/.test(t))return '아니요';
  return '';
}
function excelProducts(){
  const {result,mapping}=excelState,has=new Set(mapping.filter(Boolean));
  return result.rows.map(cells=>{
    const row=Object.fromEntries(excelFieldOrder.map(k=>[k,'']));
    mapping.forEach((field,i)=>{if(field)row[field]=String(cells[i]??'').trim();});
    for(const k of ['price_krw','invoice_qty','label_qty'])if(row[k])row[k]=normNumber(row[k]);
    row.kc_required=normKc(row.kc_required);
    if(!has.has('label_qty'))row.label_qty=row.invoice_qty;
    return {...row,image:''};
  }).filter(row=>row.sku||row.name);
}
function excelProblems(){
  const {mapping,result}=excelState,counts={};
  mapping.forEach(f=>{if(f)counts[f]=(counts[f]||0)+1;});
  const errors=[],notes=[];
  const twice=Object.keys(counts).filter(f=>counts[f]>1);
  if(twice.length)errors.push(`${twice.map(f=>excelFieldNames[f]).join(', ')} 항목이 두 열에 지정되어 있습니다. 한 열만 남겨 주세요.`);
  if(!counts.sku||!counts.name)errors.push('SKU와 상품명 열은 꼭 지정해야 합니다.');
  if(!counts.kc_required)notes.push('KC 대상 여부 열이 없어 모든 상품이 미확인으로 들어갑니다. 정보 검토에서 선택하세요.');
  if(!counts.label_qty&&counts.invoice_qty)notes.push('라벨 수량 열이 없어 인보이스 수량을 라벨 수량으로 씁니다.');
  const missing=excelFieldOrder.filter(f=>!counts[f]&&!['kc_required','label_qty','kc'].includes(f));
  if(missing.length)notes.push(`엑셀에 없는 항목: ${missing.map(f=>excelFieldNames[f]).join(', ')}. 정보 검토에서 입력할 수 있습니다.`);
  if(result.skipped)notes.push(`상품은 200개까지 가져옵니다. 나머지 ${result.skipped}줄은 제외했습니다.`);
  const dropped=result.rows.length-(errors.length?result.rows.length:excelProducts().length);
  if(!errors.length&&dropped)notes.push(`SKU와 상품명이 모두 빈 ${dropped}줄(합계 줄 등)은 제외합니다.`);
  return {errors,notes};
}
function excelPanel(){
  const {result,mapping}=excelState,{errors,notes}=excelProblems(),products=errors.length?[]:excelProducts();
  const options=i=>`<option value="">가져오지 않음</option>${excelFieldOrder.map(f=>`<option value="${f}" ${mapping[i]===f?'selected':''}>${excelFieldNames[f]}</option>`).join('')}`;
  const show=['sku','name','price_krw','origin','kc_required','invoice_qty','label_qty'];
  return `<section class="excel-review" aria-label="엑셀 열 매핑">
    <div class="excel-review-head">
      <div><h3>엑셀 열 매핑</h3><p>${esc(result.file)} · <label>시트 <select id="excel-sheet">${result.sheets.map(n=>`<option ${n===result.sheet?'selected':''}>${esc(n)}</option>`).join('')}</select></label> · ${result.header_row}번째 줄을 열 제목으로 읽었습니다 · 데이터 ${result.rows.length}줄</p></div>
      <div class="actions"><button class="btn" id="excel-cancel">취소</button><button class="btn primary" id="excel-import" ${errors.length||!products.length||busy?'disabled':''}>상품 ${products.length}개 가져오기</button></div>
    </div>
    ${errors.map(t=>`<p class="excel-error" role="alert">${esc(t)}</p>`).join('')}${notes.map(t=>`<p class="excel-note">${esc(t)}</p>`).join('')}
    <div class="excel-columns">${result.columns.map(c=>`<label class="excel-column ${mapping[c.index]?'mapped':''}">
      <span class="excel-column-head"><b>${c.letter}</b><span title="${esc(c.header)}">${esc(c.header||'(제목 없음)')}</span></span>
      <small title="${esc(c.samples.join(' / '))}">${c.samples.length?esc(c.samples.join(' / ')):'값 없음'}</small>
      <select data-excel-column="${c.index}" aria-label="${c.letter}열 ${esc(c.header)} 항목">${options(c.index)}</select>
    </label>`).join('')}</div>
    ${products.length?`<h4>가져올 상품 미리보기 <span>처음 ${Math.min(5,products.length)}개 / ${products.length}개</span></h4>
    <div class="excel-preview"><table><thead><tr>${show.map(f=>`<th>${excelFieldNames[f]}</th>`).join('')}</tr></thead><tbody>${products.slice(0,5).map(p=>`<tr>${show.map(f=>`<td>${p[f]?esc(p[f]):'<span class="excel-empty">비어 있음</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:''}
  </section>`;
}
async function readExcel(file,sheet=null){
  if(!file)return;
  if(!/\.(xlsx|xlsm)$/i.test(file.name)){excelState.error=/\.xls$/i.test(file.name)?'.xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.':'엑셀(.xlsx) 파일만 가져올 수 있습니다.';render();return;}
  if(file.size>10*1024*1024){excelState.error='엑셀 파일은 10MB 이하여야 합니다.';render();return;}
  Object.assign(excelState,{loading:true,error:''});render();
  try{
    const form=new FormData();form.append('file',file);
    const result=await (await api('/api/import-excel'+(sheet?'?sheet='+encodeURIComponent(sheet):''),{method:'POST',body:form})).json();
    Object.assign(excelState,{result,file,mapping:result.columns.map(c=>c.field)});
  }catch(err){excelState.error=err.message;if(!sheet)excelState.result=null;}
  finally{excelState.loading=false;render();}
  document.querySelector('.excel-review')?.scrollIntoView({block:'nearest'});
}
async function importExcel(){
  const products=excelProducts();
  if(!products.length||excelProblems().errors.length)return;
  if(rows.length&&!(await showNotice(`현재 작업을 엑셀의 상품 ${products.length}개로 교체할까요? 불러온 원본 PDF도 함께 지워집니다.`,true)))return;
  if(await persist(products,settings,true)){
    drafts={};openDetails.clear();pdfPick={};pdfNames={};showSource=null;clearPreview();
    const name=excelState.result.file;
    Object.assign(excelState,{result:null,file:null,mapping:[],error:''});
    message=`${name}에서 상품 ${products.length}개를 불러왔습니다. 정보 검토에서 비어 있는 항목을 확인하세요.`;
    render();
  }
}

document.addEventListener('click',async e=>{
  const t=e.target;
  if(busy||excelState.loading)return;
  if(t.id==='excel-sample'){
    try{const blob=await (await api('/api/sample.xlsx')).blob();await readExcel(new File([blob],'sample_products.xlsx'));}
    catch(err){excelState.error=err.message;render();}
    return;
  }
  if(t.id==='excel-cancel'){Object.assign(excelState,{result:null,file:null,mapping:[],error:''});render();return;}
  if(t.id==='excel-import')await importExcel();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='excel-file'&&t.files.length){const file=t.files[0];t.value='';readExcel(file);return;}
  if(t.id==='excel-sheet'){readExcel(excelState.file,t.value);return;}
  if(t.dataset.excelColumn!==undefined){
    excelState.mapping[Number(t.dataset.excelColumn)]=t.value||null;
    const y=window.scrollY;render();window.scrollTo({top:y,behavior:'instant'});
    document.querySelector(`[data-excel-column="${t.dataset.excelColumn}"]`)?.focus({preventScroll:true});
  }
});
