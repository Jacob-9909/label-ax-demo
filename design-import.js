'use strict';
// "파일로 템플릿 만들기": attach a .pdf/.ai design, review the analysis, then load the draft into the studio canvas.

const importState={open:false,phase:'pick',error:'',fileName:'',result:null,active:null,vendor:'',name:''};
const importStages=[
  ['파일 확인','PDF 또는 PDF 호환 AI인지 확인하고 첫 페이지(아트보드)를 엽니다.'],
  ['라벨 영역 찾기','아트보드 크기나 가장 바깥 테두리로 라벨 크기를 mm로 잽니다.'],
  ['글자 추출','텍스트 레이어에서 글자, 위치, 크기를 읽습니다. 스캔본은 OCR로 읽습니다.'],
  ['선·격자 감지','가로선과 세로선으로 행과 열을 만들고, 선이 없는 곳은 병합합니다.'],
  ['LLM 항목 매핑','각 글자가 상품명, 원산지 같은 상품 항목인지 고정 문구인지 분류합니다.'],
  ['템플릿 초안 만들기','격자형 또는 자유 배치형 초안을 만들고 글자 크기와 정렬을 옮깁니다.'],
  ['인쇄 검사','예시 상품으로 실제 PDF를 그려 글자 넘침을 확인합니다.']
];
const fieldOptions=[...Object.entries(templateFieldNames),['empty','제외']];

function importView(){
  const s=importState,phase=s.phase;
  const stepper=[['pick','파일 첨부'],['busy','분석'],['review','검토와 수정'],['apply','캔버스로 가져오기']].map(([id,title],i)=>{
    const order=['pick','busy','review','apply'],state=order.indexOf(id)<order.indexOf(phase)?'done':id===phase?'current':'';
    return `<li class="${state}" ${id===phase?'aria-current="step"':''}><span>${i+1}</span>${title}</li>`;
  }).join('');
  return `<div class="studio import-mode">
    <header class="studio-bar">
      <button type="button" class="btn" id="import-close">${icon('undo')}디자인으로 돌아가기</button>
      <div class="studio-heading"><h2 tabindex="-1">파일로 템플릿 만들기</h2></div>
      <ol class="import-stepper" aria-label="진행 단계">${stepper}</ol>
    </header>
    <div class="import-body">${phase==='review'?importReview():importPick()}</div>
  </div>`;
}
function importPick(){
  const s=importState,busyNow=s.phase==='busy';
  return `<div class="import-pick">
    <section class="import-drop ${busyNow?'working':''}" id="import-drop" aria-busy="${busyNow}">
      <div class="import-drop-mark" aria-hidden="true">PDF<br>AI</div>
      <h3>${busyNow?`${esc(s.fileName)} 분석 중`:'기존 라벨 디자인 파일을 끌어다 놓으세요'}</h3>
      <p>${busyNow?'글자와 선을 읽어 템플릿 초안을 만들고 있습니다. 스캔본은 OCR 때문에 시간이 더 걸립니다.':'.pdf 또는 PDF 호환으로 저장한 .ai 파일, 20MB 이하. 여러 페이지면 첫 페이지만 사용합니다.'}</p>
      ${s.error?`<p class="import-error" role="alert">${icon('warn')}<span>${esc(s.error)}</span></p>`:''}
      <div class="import-actions">
        <label class="btn primary upload-label" for="design-file">${icon('upload')}파일 선택</label>
        <input id="design-file" type="file" accept=".pdf,.ai,application/pdf,application/postscript,application/illustrator" ${busyNow?'disabled':''}>
      </div>
      <div class="import-samples"><span>파일이 없으면 샘플로 해 보세요</span>
        ${[['grid','격자 라벨'],['free','자유 배치 라벨'],['scan','스캔본 (OCR)']].map(([kind,title])=>`<span class="sample-pair"><button type="button" class="btn" data-import-sample="${kind}" ${busyNow?'disabled':''}>${title}</button><a href="/api/sample-design.pdf?kind=${kind}" class="icon-btn" aria-label="${title} 샘플 PDF 받기" title="샘플 PDF 받기">${icon('external')}</a></span>`).join('')}
      </div>
    </section>
    <section class="import-process" aria-label="처리 과정">
      <h3>파일을 올리면 이렇게 처리합니다</h3>
      <ol class="process-list ${busyNow?'running':''}">${importStages.map(([title,detail],i)=>`<li><span class="process-no">${i+1}</span><div><b>${title}${i===4?' <em>LLM 예시</em>':''}</b><p>${detail}</p></div></li>`).join('')}</ol>
      <p class="inspector-note">LLM API는 아직 연결하지 않았습니다. 4번째 단계는 실제 호출과 같은 요청과 응답 형식을 규칙으로 만들어 보여 줍니다. 결과는 저장하지 않으며, 캔버스로 가져온 뒤 직접 저장해야 템플릿이 됩니다.</p>
      <p class="inspector-note">AI 파일은 Illustrator에서 "PDF 호환 파일 만들기"를 켠 채 저장해야 읽을 수 있습니다. 끈 채 저장했다면 PDF로 내보내 주세요.</p>
    </section>
  </div>`;
}
function confidenceText(item){
  const ocr=item.confidence!=null?` · OCR ${Math.round(item.confidence)}%`:'';
  return `${Math.round(item.score*100)}%${ocr}`;
}
function importReview(){
  const r=importState.result,layout=r.template.layout,grid=!!layout.grid;
  const boxes=r.items.map(item=>`<button type="button" class="source-box ${item.field==='static'?'static':item.field==='empty'?'excluded':''} ${importState.active===item.id?'active':''}" data-import-item="${item.id}" style="left:${item.x/r.label.width*100}%;top:${item.y/r.label.height*100}%;width:${item.w/r.label.width*100}%;height:${item.h/r.label.height*100}%" aria-label="${item.id+1}번 ${esc(item.text)}"><span>${item.id+1}</span></button>`).join('');
  const rows=r.items.map(item=>`<tr class="${importState.active===item.id?'active':''} ${item.score<0.6?'low':''}" data-import-row="${item.id}">
      <td class="item-no">${item.id+1}</td>
      <td class="item-text"><span title="${esc(item.text)}">${esc(item.text)}</span><small>${esc(item.reason)} · <b class="item-score">신뢰도 ${confidenceText(item)}</b></small></td>
      <td><select data-import-field="${item.id}" aria-label="${item.id+1}번 항목">${fieldOptions.map(([key,name])=>`<option value="${key}" ${item.field===key?'selected':''}>${name}</option>`).join('')}</select></td>
      <td><input data-import-label="${item.id}" value="${esc(item.label)}" maxlength="80" aria-label="${item.id+1}번 앞 문구" ${item.field==='static'||item.field==='empty'?'disabled':''}></td>
    </tr>`).join('');
  const warnCount=r.steps.filter(step=>step.status==='warn').length;
  const stepRows=r.steps.map(step=>`<li class="is-${step.status}"><span class="step-mark">${icon(step.status==='warn'?'warn':'check')}</span><div><b>${esc(step.title)}</b><p>${esc(step.detail)}</p></div></li>`).join('');
  return `<div class="import-review">
    <section class="import-col import-source">
      <div class="studio-section-head"><h3>원본 <span>${esc(r.file.name)}</span></h3><span class="import-meta">${r.label.width} × ${r.label.height} mm · ${esc(r.file.text_source)}</span></div>
      <div class="source-frame" style="aspect-ratio:${r.label.width}/${r.label.height}"><img src="${r.source_image}" alt="원본 라벨 디자인">${boxes}</div>
      <p class="inspector-note">번호는 오른쪽 매핑 표의 순서입니다. 파란 상자는 상품 항목, 회색은 고정 문구입니다.</p>
      <details class="analysis-details"><summary>분석 과정 <span>${r.steps.length}단계${warnCount?` · 확인 ${warnCount}건`:' · 모두 완료'}</span></summary>
        <ol class="analysis-steps">${stepRows}</ol>
      </details>
      <details class="analysis-details llm-json"><summary>LLM 요청과 응답 <em>예시</em></summary>
        <p class="inspector-note">실제 LLM을 연결하면 아래 요청을 보내고 같은 형식의 응답을 받습니다. 지금은 규칙으로 응답을 만들었습니다.</p>
        <pre>${esc(JSON.stringify(r.llm.request,null,2))}</pre><pre>${esc(JSON.stringify(r.llm.response,null,2))}</pre>
      </details>
    </section>
    <section class="import-col import-mapping">
      <div class="studio-section-head"><h3>항목 매핑 <span>${r.items.length}개</span></h3><span class="import-meta">${grid?`격자형 ${layout.grid.rows.length}행 ${layout.grid.cols.length}열`:`자유 배치형 블록 ${layout.elements.length}개`}</span></div>
      <p class="studio-hint">LLM이 나눈 결과를 확인하세요. 상품마다 바뀌는 값은 상품 항목으로, 모든 상품에 같은 문구는 고정 문구로 둡니다. 원본의 값(예: 대한민국)은 템플릿에 남지 않고 상품 데이터로 채워집니다.</p>
      <div class="mapping-wrap"><table class="mapping-table"><colgroup><col class="col-no"><col><col class="col-field"><col class="col-label"></colgroup><thead><tr><th>#</th><th>원본 글자</th><th>항목</th><th>앞 문구</th></tr></thead><tbody>${rows}</tbody></table></div>
    </section>
    <section class="import-col import-result">
      <h3>템플릿 초안</h3>
      <label class="ins-field">업체명<input id="import-vendor" value="${esc(importState.vendor)}" maxlength="100" placeholder="저장할 때 입력해도 됩니다"></label>
      <label class="ins-field">템플릿 이름<input id="import-name" value="${esc(importState.name)}" maxlength="100"></label>
      <dl class="geometry"><div><dt>가로</dt><dd>${layout.width}</dd></div><div><dt>세로</dt><dd>${layout.height}</dd></div><div><dt>기본</dt><dd>${layout.font_size}pt</dd></div><div><dt>방식</dt><dd>${grid?'격자':'자유'}</dd></div></dl>
      <figure class="import-preview"><img src="${r.preview}" alt="가져온 초안을 예시 상품으로 그린 PDF"><figcaption>처음 분석한 초안을 예시 상품으로 그린 PDF입니다. 매핑을 바꾼 결과는 캔버스의 PDF 미리보기에서 확인하세요.</figcaption></figure>
      <div class="import-apply"><button type="button" class="btn" id="import-again">다른 파일</button><button type="button" class="btn primary" id="import-apply">${icon('arrowRight')}캔버스로 가져오기</button></div>
    </section>
  </div>`;
}

async function runImport(file){
  if(!file)return;
  if(!/\.(pdf|ai)$/i.test(file.name)){importState.error='PDF 또는 AI 파일만 템플릿으로 만들 수 있습니다.';render();return;}
  if(file.size>20*1024*1024){importState.error='디자인 파일은 20MB 이하여야 합니다.';render();return;}
  Object.assign(importState,{phase:'busy',error:'',fileName:file.name});render();
  try{
    const form=new FormData();form.append('file',file);
    const result=await (await api('/api/template-import',{method:'POST',body:form})).json();
    Object.assign(importState,{phase:'review',result,active:null,vendor:result.template.vendor,name:result.template.name});
  }catch(err){
    Object.assign(importState,{phase:'pick',error:err.message});
  }
  render();
}
async function runSample(kind){
  try{
    const blob=await (await api('/api/sample-design.pdf?kind='+kind)).blob();
    await runImport(new File([blob],`label-design-${kind}.pdf`,{type:'application/pdf'}));
  }catch(err){importState.error=err.message;importState.phase='pick';render();}
}
function remapItem(id,field,label){
  const r=importState.result,item=r.items[id],layout=r.template.layout;
  item.field=field;
  item.label=field==='static'||field==='empty'?'':label??(item.label||fieldPrefixes[field]||'');
  const slots=layout.grid?layout.grid.cells:layout.elements;
  r.slot_items.forEach((n,i)=>{
    if(n!==id)return;
    const slot=slots[i];
    slot.key=field==='empty'?(layout.grid?'empty':'static'):field;
    slot.label=item.label;
    slot.text=field==='static'?item.text:'';
    if(field==='empty'&&layout.grid)slot.font_size=null;
  });
}
function importedDraft(){
  const r=importState.result,layout=structuredClone(r.template.layout),excluded=new Set(r.items.filter(i=>i.field==='empty').map(i=>i.id));
  if(layout.elements){
    layout.elements=layout.elements.filter((_,i)=>!excluded.has(r.slot_items[i]));
    if(!layout.elements.length)layout.elements=defaultElements(layout.width,layout.height);
  }
  return {vendor:importState.vendor.trim(),name:importState.name.trim(),width:layout.width,height:layout.height,font_size:layout.font_size,
    elements:layout.elements||defaultElements(layout.width,layout.height),grid:layout.grid||createGrid(layout.width,layout.height)};
}
async function applyImport(){
  if(templateDirty&&!(await showNotice('작성 중인 템플릿을 가져온 초안으로 바꿀까요?',true)))return;
  const r=importState.result;
  templateEditing=null;templateDraft=importedDraft();templateMode=r.template.layout.grid?'grid':'free';
  gridSelection=[0];previousBlocks=null;templateDirty=true;studioReset();
  message=`${r.file.name}에서 템플릿 초안을 만들었습니다. 업체명과 이름을 확인하고 저장하세요.`;
  Object.assign(importState,{open:false,phase:'pick',result:null,error:''});
  render();
  $(templateDraft.vendor?'#tpl-name':'#tpl-vendor').focus();
}
function setActiveItem(id){
  importState.active=id;
  document.querySelectorAll('[data-import-item]').forEach(n=>n.classList.toggle('active',Number(n.dataset.importItem)===id));
  document.querySelectorAll('[data-import-row]').forEach(n=>n.classList.toggle('active',Number(n.dataset.importRow)===id));
}

document.addEventListener('click',async e=>{
  const t=e.target;
  if(t.closest('#open-import')){Object.assign(importState,{open:true,phase:importState.result?'review':'pick',error:''});render();$('#stage h2').focus();return;}
  if(!t.closest('.import-mode')||busy)return;
  if(t.closest('#import-close')){importState.open=false;render();return;}
  if(t.closest('#import-again')){Object.assign(importState,{phase:'pick',result:null,error:''});render();return;}
  if(t.closest('#import-apply')){await applyImport();return;}
  const sample=t.closest('[data-import-sample]');
  if(sample){await runSample(sample.dataset.importSample);return;}
  const box=t.closest('[data-import-item]');
  if(box){const id=Number(box.dataset.importItem);setActiveItem(id);document.querySelector(`[data-import-field="${id}"]`)?.focus();return;}
  const row=t.closest('[data-import-row]');
  if(row)setActiveItem(Number(row.dataset.importRow));
});
document.addEventListener('focusin',e=>{const row=e.target.closest?.('[data-import-row]');if(row)setActiveItem(Number(row.dataset.importRow));});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='design-file'&&t.files.length){const file=t.files[0];t.value='';runImport(file);return;}
  if(t.dataset.importField!==undefined){
    const id=Number(t.dataset.importField);remapItem(id,t.value);
    const scroll=document.querySelector('.mapping-wrap')?.scrollTop||0;
    render();const wrap=document.querySelector('.mapping-wrap');if(wrap)wrap.scrollTop=scroll;
    document.querySelector(`[data-import-field="${id}"]`)?.focus();
  }
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.dataset.importLabel!==undefined){const id=Number(t.dataset.importLabel);remapItem(id,importState.result.items[id].field,t.value);return;}
  if(t.id==='import-vendor')importState.vendor=t.value;
  if(t.id==='import-name')importState.name=t.value;
});
document.addEventListener('dragover',e=>{
  const zone=e.target.closest?.('#import-drop');
  if(!zone||!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();e.dataTransfer.dropEffect=importState.phase==='busy'?'none':'copy';zone.classList.add('drag-active');
});
document.addEventListener('dragleave',e=>{const zone=e.target.closest?.('#import-drop');if(zone&&!zone.contains(e.relatedTarget))zone.classList.remove('drag-active');});
document.addEventListener('drop',e=>{
  const zone=e.target.closest?.('#import-drop');
  if(!zone||!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();zone.classList.remove('drag-active');
  if(importState.phase==='busy')return;
  const files=[...e.dataTransfer.files];
  if(files.length>1){importState.error='템플릿으로 만들 파일을 하나만 올려 주세요.';render();return;}
  runImport(files[0]);
});
