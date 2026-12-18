'use strict';
// Step 01: the two import sources (product PDF, table file) and the column mapping for .xlsx/.csv files.
// The server suggests a column mapping; the user confirms it here.

const tableState={result:null,file:null,mapping:[],error:'',loading:false};
const tableFieldNames=Object.fromEntries([...fields,['kc_required','KC 대상 여부']]);
const tableFieldOrder=[...keys,'kc_required'];

function sourceCard({kind,icon,title,desc,limits,status,actions,drop='이 영역에 파일을 끌어다 놓아도 됩니다.'}){
  return `<section class="import-source ${kind}" aria-labelledby="${kind}-title">
    <div class="import-source-head"><span class="import-source-icon" aria-hidden="true">${icon}</span><div><h3 id="${kind}-title">${title}</h3><p>${desc}</p></div></div>
    <ul class="import-source-limits">${limits.map(t=>`<li>${t}</li>`).join('')}</ul>
    <div class="import-source-status">${status}</div>
    <div class="import-source-actions">${actions}</div>
    <p class="import-source-drop">${drop}</p>
  </section>`;
}
function pdfSourceCard(){
  const loaded=source?`<p>불러온 파일: ${esc(sources.length>1?`${sources.length}개`:source)}${sources.length?` <button class="row-link" id="show-source">${showSource!==null?'원본 닫기':'원본 미리보기'}</button>`:''}</p>`:'';
  return sourceCard({kind:'source-card',icon:'PDF',title:'상품 정보 PDF',
    desc:'한 쪽에 상품 하나씩, <code>sku:</code> 같은 필드명이 있는 PDF를 읽습니다. 스캔본은 OCR로 읽습니다.',
    limits:['.pdf','최대 10개','파일당 20MB','합계 40MB'],status:loaded,
    actions:`<label class="btn primary upload-label" for="pdf-file">PDF 가져오기</label><input id="pdf-file" type="file" accept="application/pdf,.pdf" multiple ${busy?'disabled':''}><button class="btn" id="reset" ${busy?'disabled':''}>샘플로 해 보기</button><a class="btn" href="/api/sample.pdf">샘플 받기</a>`});
}
function tableSourceCard(){
  const s=tableState;
  const status=s.loading?'<p>파일을 읽고 있습니다.</p>':s.error?`<p class="table-error" role="alert">${esc(s.error)}</p>`:'';
  return sourceCard({kind:'table-card',icon:'XLSX<br>CSV',title:'상품 정보 엑셀 · CSV',
    desc:'열 제목을 찾아 상품 항목에 맞춥니다. 가져오기 전에 열 매핑을 확인하고 고칠 수 있습니다.',
    limits:['.xlsx','.csv','파일당 10MB','상품 200개'],status,
    actions:`<label class="btn primary upload-label" for="table-file">엑셀·CSV 가져오기</label><input id="table-file" type="file" accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${busy||s.loading?'disabled':''}><button class="btn" id="table-sample" ${busy||s.loading?'disabled':''}>샘플로 해 보기</button><a class="btn" href="/api/sample.xlsx">샘플 받기</a>`,
    drop:'이 영역에 파일을 끌어다 놓아도 됩니다. 샘플은 엑셀이며 <a href="/api/sample-products.csv">CSV 샘플</a>도 있습니다.'});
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
    for(const k of ['price_krw','invoice_qty','label_qty'])if(row[k])row[k]=normNumber(row[k]);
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
function tablePanel(){
  const {result,mapping}=tableState,{errors,notes}=tableProblems(),products=errors.length?[]:tableProducts();
  const options=i=>`<option value="">가져오지 않음</option>${tableFieldOrder.map(f=>`<option value="${f}" ${mapping[i]===f?'selected':''}>${tableFieldNames[f]}</option>`).join('')}`;
  const show=['sku','name','price_krw','origin','kc_required','invoice_qty','label_qty'];
  return `<section class="table-review" aria-label="열 매핑">
    <div class="table-review-head">
      <div><h3>열 매핑</h3><p>${esc(result.file)} · ${result.sheet==='CSV'?'CSV':`<label>시트 <select id="table-sheet">${result.sheets.map(n=>`<option ${n===result.sheet?'selected':''}>${esc(n)}</option>`).join('')}</select></label>`} · ${result.header_row}번째 줄을 열 제목으로 읽었습니다 · 데이터 ${result.rows.length}줄</p></div>
      <div class="actions"><button class="btn" id="table-cancel">취소</button><button class="btn primary" id="table-import" ${errors.length||!products.length||busy?'disabled':''}>상품 ${products.length}개 가져오기</button></div>
    </div>
    ${errors.map(t=>`<p class="table-error" role="alert">${esc(t)}</p>`).join('')}${notes.map(t=>`<p class="table-note">${esc(t)}</p>`).join('')}
    <div class="table-columns">${result.columns.map(c=>`<label class="table-column ${mapping[c.index]?'mapped':''}">
      <span class="table-column-head"><b>${c.letter}</b><span title="${esc(c.header)}">${esc(c.header||'(제목 없음)')}</span></span>
      <small title="${esc(c.samples.join(' / '))}">${c.samples.length?esc(c.samples.join(' / ')):'값 없음'}</small>
      <select data-table-column="${c.index}" aria-label="${c.letter}열 ${esc(c.header)} 항목">${options(c.index)}</select>
    </label>`).join('')}</div>
    ${products.length?`<h4>가져올 상품 미리보기 <span>처음 ${Math.min(5,products.length)}개 / ${products.length}개</span></h4>
    <div class="table-preview"><table><thead><tr>${show.map(f=>`<th>${tableFieldNames[f]}</th>`).join('')}</tr></thead><tbody>${products.slice(0,5).map(p=>`<tr>${show.map(f=>`<td>${p[f]?esc(p[f]):'<span class="table-empty">비어 있음</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:''}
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
    Object.assign(tableState,{result,file,mapping:result.columns.map(c=>c.field)});
  }catch(err){tableState.error=err.message;if(!sheet)tableState.result=null;}
  finally{tableState.loading=false;render();}
  document.querySelector('.table-review')?.scrollIntoView({block:'nearest'});
}
async function importTable(){
  const products=tableProducts();
  if(!products.length||tableProblems().errors.length)return;
  if(rows.length&&!(await showNotice(`현재 작업을 ${tableState.result.file}의 상품 ${products.length}개로 교체할까요? 불러온 원본 PDF도 함께 지워집니다.`,true)))return;
  if(await persist(products,settings,true)){
    drafts={};openDetails.clear();pdfPick={};pdfNames={};showSource=null;clearPreview();
    const name=tableState.result.file;
    Object.assign(tableState,{result:null,file:null,mapping:[],error:''});
    message=`${name}에서 상품 ${products.length}개를 불러왔습니다. 정보 검토에서 비어 있는 항목을 확인하세요.`;
    render();
  }
}

document.addEventListener('click',async e=>{
  const t=e.target;
  if(busy||tableState.loading)return;
  if(t.id==='table-sample'){
    try{const blob=await (await api('/api/sample.xlsx')).blob();await readTable(new File([blob],'sample_products.xlsx'));}
    catch(err){tableState.error=err.message;render();}
    return;
  }
  if(t.id==='table-cancel'){Object.assign(tableState,{result:null,file:null,mapping:[],error:''});render();return;}
  if(t.id==='table-import')await importTable();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='table-file'&&t.files.length){const file=t.files[0];t.value='';readTable(file);return;}
  if(t.id==='table-sheet'){readTable(tableState.file,t.value);return;}
  if(t.dataset.tableColumn!==undefined){
    tableState.mapping[Number(t.dataset.tableColumn)]=t.value||null;
    const y=window.scrollY;render();window.scrollTo({top:y,behavior:'instant'});
    document.querySelector(`[data-table-column="${t.dataset.tableColumn}"]`)?.focus({preventScroll:true});
  }
});
