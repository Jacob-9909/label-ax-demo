'use strict';
// Step 01: the two import sources (product PDF, table file) and the column mapping for .xlsx/.csv files.
// The server suggests a column mapping; the user confirms it here.

const tableState={result:null,file:null,mapping:[],error:'',loading:false,remember:false};
const tableFieldNames=Object.fromEntries([...fields,['kc_required','KC 대상 여부']]);
const tableFieldOrder=[...keys,'kc_required'];

function importSources(){
  const {loading,error}=tableState;
  const disabled=busy||loading?'disabled':'';
  const files=sources.length>1?sources.length+'개':source;
  return `<section class="import-source source-card" aria-label="상품 파일 업로드">
    <div class="file-prompt">
      ${icon('upload')}
      <div><strong>상품 파일을 여기에 놓거나 선택하세요</strong>
        <p>엑셀 / CSV 10MB, 최대 200개 상품 <span>PDF 최대 10개, 파일당 20MB, 합계 40MB</span></p>
      </div>
    </div>
    <div class="file-buttons">
      <label class="with-icon i-table btn upload-label" for="table-file">엑셀 / CSV 선택</label>
      <input id="table-file" type="file" accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${disabled}>
      <label class="with-icon i-file-type-pdf btn upload-label" for="pdf-file">PDF 선택</label>
      <input id="pdf-file" type="file" accept="application/pdf,.pdf" multiple ${disabled}>
    </div>
    ${loading?'<p role="status">열 제목과 데이터를 읽고 있습니다.</p>':''}
    ${error?`<p class="table-error" role="alert">${esc(error)}</p>`:''}
    ${source?`<p class="file-origin">불러온 파일: ${esc(files)} ${sources.length?`<button class="row-link" id="show-source">${showSource!==null?'원본 닫기':'원본 미리보기'}</button>`:''}</p>`:''}
  </section>`;
}
const normNumber=v=>{const t=String(v).replace(/[,\s원₩]/g,'');return /^\d+(\.0+)?$/.test(t)?String(Math.round(Number(t))):String(v);};
function normKc(v){
  const t=String(v).trim().toLowerCase();
  if(/^(y|yes|o|예|네|대상|필요|해당|true|1)$/.test(t))return '예';
  if(/^(n|no|x|아니요|아니오|비대상|불필요|해당없음|미대상|false|0|-)$/.test(t))return '아니요';
  return '';
}
function tableProducts(){
  const {result,mapping}=tableState,has=new Set(mapping.filter(Boolean));
  return result.rows.map(cells=>{
    const row=Object.fromEntries(tableFieldOrder.map(k=>[k,'']));
    mapping.forEach((field,i)=>{if(field)row[field]=String(cells[i]??'').trim();});
    if(row.price_krw)row.price_krw=normNumber(row.price_krw);
    for(const k of ['invoice_qty','label_qty'])if(row[k])row[k]=normNumber(row[k].replace(/\s*(개|EA|매|장)$/i,''));
    row.kc_required=normKc(row.kc_required);
    if(!has.has('label_qty'))row.label_qty=row.invoice_qty;
    return {...row,image:''};
  }).filter(row=>row.sku||row.name);
}
function tableProblems(){
  const {mapping,result}=tableState,counts={};
  mapping.forEach(f=>{if(f)counts[f]=(counts[f]||0)+1;});
  const errors=[],notes=[];
  const twice=Object.keys(counts).filter(f=>counts[f]>1);
  if(twice.length)errors.push(`${twice.map(f=>tableFieldNames[f]).join(', ')} 항목이 두 열에 지정되어 있습니다. 한 열만 남겨 주세요.`);
  if(!counts.sku||!counts.name)errors.push('SKU와 상품명 열은 꼭 지정해야 합니다.');
  if(!counts.kc_required)notes.push('KC 대상 여부 열이 없어 모든 상품이 미확인으로 들어갑니다. 정보 검토에서 선택하세요.');
  if(!counts.label_qty&&counts.invoice_qty)notes.push('라벨 수량 열이 없어 인보이스 수량을 라벨 수량으로 씁니다.');
  const missing=tableFieldOrder.filter(f=>!counts[f]&&!['kc_required','label_qty','kc'].includes(f));
  if(missing.length)notes.push(`파일에 없는 항목: ${missing.map(f=>tableFieldNames[f]).join(', ')}. 정보 검토에서 입력할 수 있습니다.`);
  if(result.skipped)notes.push(`상품은 200개까지 가져옵니다. 나머지 ${result.skipped}줄은 제외했습니다.`);
  const dropped=result.rows.length-(errors.length?result.rows.length:tableProducts().length);
  if(!errors.length&&dropped)notes.push(`SKU와 상품명이 모두 빈 ${dropped}줄(합계 줄 등)은 제외합니다.`);
  return {errors,notes};
}
function mappingSignature(result){
  return JSON.stringify([result.sheet,result.columns.map(c=>c.header)]);
}
function savedMappings(){
  try{
    const entries=JSON.parse(localStorage.getItem('label-column-mappings:'+currentUser.id)??'[]');
    return Array.isArray(entries)?entries:[];
  }catch{return [];}
}
function savedMapping(result){
  const entry=savedMappings().find(entry=>Array.isArray(entry)&&entry[0]===mappingSignature(result));
  const mapping=entry?.[1];
  return Array.isArray(mapping)&&mapping.length===result.columns.length&&mapping.every(f=>f===null||tableFieldOrder.includes(f))?mapping:null;
}
function tablePanel(){
  const {result,mapping}=tableState,{errors,notes}=tableProblems(),products=errors.length?[]:tableProducts();
  const options=i=>`<option value="">가져오지 않음</option>${tableFieldOrder.map(f=>`<option value="${f}" ${mapping[i]===f?'selected':''}>${tableFieldNames[f]}</option>`).join('')}`;
  const show=['sku','name','price_krw','origin','kc_required','invoice_qty','label_qty'];
  return `<section class="table-review" aria-label="열 매핑">
    <div class="table-review-head">
      <div><h3>열 매핑</h3><p>${esc(result.file)} / ${result.sheet==='CSV'?'CSV':`<label>시트 <select id="table-sheet">${result.sheets.map(n=>`<option ${n===result.sheet?'selected':''}>${esc(n)}</option>`).join('')}</select></label>`} / ${result.header_row}번째 줄을 열 제목으로 읽었습니다 / 데이터 ${result.rows.length}줄</p></div>
      <div class="actions"><button class="btn" id="table-cancel">취소</button><button class="btn primary" id="table-import" ${errors.length||!products.length||busy?'disabled':''}>상품 ${products.length}개 가져오기</button></div>
    </div>
    <div class="mapping-actions">
      <label><input type="checkbox" id="remember-mapping" ${tableState.remember?'checked':''}> 이 브라우저에 열 매핑 저장</label>
      ${savedMapping(result)?'<button class="row-link" id="reuse-mapping">저장한 매핑 적용</button>':''}
    </div>
    ${errors.map(t=>`<p class="table-error" role="alert">${esc(t)}</p>`).join('')}
    ${notes.length?`<details class="table-notes"><summary>가져오기 참고사항 ${notes.length}건</summary><ul>${notes.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></details>`:''}
    <div class="table-columns">
      <div class="table-column mapping-labels" aria-hidden="true"><span>원본 열</span><span>예시 값</span><span>가져올 항목</span><span>선택 근거</span></div>
      ${result.columns.map(c=>`<div class="table-column">
      <label class="table-column-head" for="map-column-${c.index}"><b>${c.letter}</b><span title="${esc(c.header)}">${esc(c.header||'(제목 없음)')}</span></label>
      <small class="column-values" title="${esc(c.samples.join(' / '))}">${c.samples.length?esc(c.samples.join(' / ')):'값 없음'}</small>
      <select id="map-column-${c.index}" data-table-column="${c.index}">${options(c.index)}</select>
      <small class="column-reason">${!mapping[c.index]?'제외':mapping[c.index]===c.field?esc(c.reason||'제목 일치'):'사용자 지정'}</small>
    </div>`).join('')}</div>
    ${products.length?`<details class="table-notes"><summary>가져올 상품 미리보기 (${Math.min(5,products.length)}개)</summary>
    <div class="table-preview"><table><thead><tr>${show.map(f=>`<th>${tableFieldNames[f]}</th>`).join('')}</tr></thead><tbody>${products.slice(0,5).map(p=>`<tr>${show.map(f=>`<td>${p[f]?esc(p[f]):'<span class="table-empty">비어 있음</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`:''}
  </section>`;
}
async function readTable(file,sheet=null){
  if(!file)return;
  if(!/\.(xlsx|xlsm|csv)$/i.test(file.name)){tableState.error=/\.xls$/i.test(file.name)?'.xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.':'.xlsx 또는 .csv 파일만 가져올 수 있습니다.';render();return;}
  if(file.size>10*1024*1024){tableState.error='파일은 10MB 이하여야 합니다.';render();return;}
  Object.assign(tableState,{loading:true,error:''});render();
  try{
    const form=new FormData();form.append('file',file);
    const result=await (await api('/api/import-table'+(sheet?'?sheet='+encodeURIComponent(sheet):''),{method:'POST',body:form})).json();
    Object.assign(tableState,{result,file,mapping:result.columns.map(c=>c.field),remember:false});
  }catch(err){tableState.error=err.message;if(!sheet)tableState.result=null;}
  finally{tableState.loading=false;render();}
  document.querySelector('.table-review')?.scrollIntoView({block:'nearest'});
}
async function importTable(){
  const products=tableProducts();
  if(!products.length||tableProblems().errors.length)return;
  if(rows.length&&!(await showNotice(`현재 작업을 ${tableState.result.file}의 상품 ${products.length}개로 교체할까요? 이전 상품과 원본 PDF는 이력에 보관됩니다.`,true)))return;
  if(await persist(products,settings,true)){
    resetImportedProducts();
    const name=tableState.result.file;
    let mappingSaveFailed=false;
    if(tableState.remember){
      const signature=mappingSignature(tableState.result);
      const entries=[[signature,tableState.mapping],...savedMappings().filter(e=>Array.isArray(e)&&e[0]!==signature)].slice(0,20);
      try{localStorage.setItem('label-column-mappings:'+currentUser.id,JSON.stringify(entries));}
      catch{mappingSaveFailed=true;}
    }
    Object.assign(tableState,{result:null,file:null,mapping:[],error:''});
    message=`${name}에서 상품 ${products.length}개를 불러왔습니다. 상품 목록에서 비어 있는 항목과 수량을 확인하세요.`;
    if(mappingSaveFailed)message+=' 이 브라우저에 열 매핑을 저장하지 못했습니다.';
    render();
    revealWorkResult('#stage > .notice');
  }
}

document.addEventListener('click',async e=>{
  const t=e.target;
  if(busy||tableState.loading)return;
  if(t.id==='table-cancel'){Object.assign(tableState,{result:null,file:null,mapping:[],error:''});render();return;}
  if(t.id==='reuse-mapping'){
    const mapping=savedMapping(tableState.result);
    if(mapping){tableState.mapping=mapping;render();document.querySelector('#table-import:not(:disabled),[data-table-column]')?.focus();}
    return;
  }
  if(t.id==='table-import')await importTable();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='table-file'&&t.files.length){const file=t.files[0];t.value='';readTable(file);return;}
  if(t.id==='table-sheet'){readTable(tableState.file,t.value);return;}
  if(t.id==='remember-mapping'){tableState.remember=t.checked;return;}
  if(t.dataset.tableColumn!==undefined){
    tableState.mapping[Number(t.dataset.tableColumn)]=t.value||null;
    const y=window.scrollY;render();window.scrollTo({top:y,behavior:'instant'});
    document.querySelector(`[data-table-column="${t.dataset.tableColumn}"]`)?.focus({preventScroll:true});
  }
});
