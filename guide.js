'use strict';
const descriptions = {
  id:'작업 공간 식별자. 현재 1개 행만 사용', revision:'동시 수정 충돌을 막는 버전',
  products:'상품 정보, 이미지, 상품별 규격을 담은 JSON 배열', source_name:'가져온 원본 PDF 파일명',
  source_pdf:'원본 PDF 바이너리', updated_at:'최근 저장 시각', layout:'규격과 글자 크기',
  vendor:'업체명', name:'파일명 또는 템플릿 이름', position:'원본 PDF의 순서', data:'원본 PDF 바이너리'
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
(async()=>{
  const box=document.querySelector('#db-info');
  try {
    const response=await fetch('/api/database'); if(!response.ok) throw Error('DB 연결 상태를 확인해 주세요.');
    const db=await response.json();
    box.innerHTML=`<div class="db-stats"><span>작업 버전 <b>${escapeHtml(db.revision)}</b></span><span>저장 상품 <b>${escapeHtml(db.product_count)}개</b></span><span>원본 PDF <b>${escapeHtml(db.source_name || '없음')}${db.source_count>1?' 외 '+(db.source_count-1)+'개':''}</b></span><span>원본 크기 <b>${db.source_bytes == null ? '-' : (db.source_bytes/1024/1024).toFixed(2)+' MB'}</b></span></div><h3 class="db-heading">label_workspace</h3><div class="table-wrap"><table class="db-table"><thead><tr><th>컬럼</th><th>PostgreSQL 자료형</th><th>저장 내용</th><th>NULL 허용</th></tr></thead><tbody>${db.columns.map(c=>`<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${escapeHtml(descriptions[c.name]||'추가된 컬럼')}</td><td>${c.nullable==='YES'?'허용':'불가'}</td></tr>`).join('')}</tbody></table></div><h3 class="db-heading">label_templates <small>저장된 템플릿 ${escapeHtml(db.template_count)}개</small></h3><div class="table-wrap"><table class="db-table"><thead><tr><th>컬럼</th><th>PostgreSQL 자료형</th><th>저장 내용</th><th>NULL 허용</th></tr></thead><tbody>${db.template_columns.map(c=>`<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${escapeHtml(c.name==='id'?'템플릿 식별자':descriptions[c.name]||'추가된 컬럼')}</td><td>${c.nullable==='YES'?'허용':'불가'}</td></tr>`).join('')}</tbody></table></div><h3 class="db-heading">label_source_files <small>원본 PDF ${escapeHtml(db.source_count)}개</small></h3><div class="table-wrap"><table class="db-table"><thead><tr><th>컬럼</th><th>PostgreSQL 자료형</th><th>저장 내용</th><th>NULL 허용</th></tr></thead><tbody>${db.source_columns.map(c=>`<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${escapeHtml(descriptions[c.name]||'추가된 컬럼')}</td><td>${c.nullable==='YES'?'허용':'불가'}</td></tr>`).join('')}</tbody></table></div>`;
  } catch(error) {box.innerHTML=`<p class="error">${escapeHtml(error.message)}</p>`;}
})();
