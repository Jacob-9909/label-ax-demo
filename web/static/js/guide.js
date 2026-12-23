'use strict';
const descriptions = {
  id:'각 테이블의 식별자', user_id:'소유한 사용자 번호', revision:'동시 수정 충돌을 막는 버전',
  products:'상품 정보, 이미지, 상품별 규격을 담은 JSON 배열', source_name:'가져온 원본 PDF 파일명',
  source_pdf:'원본 PDF 바이너리', updated_at:'최근 저장 시각', layout:'규격과 글자 크기',
  deleted_at:'목록에서 숨긴 시각', replaced_at:'작업을 교체한 시각',
  vendor:'업체명', name:'파일명 또는 템플릿 이름', position:'원본 PDF의 순서', data:'원본 PDF 바이너리'
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
document.querySelector('#database-guide').addEventListener('toggle',async function(){
  const box=document.querySelector('#db-info');
  if(!this.open||box.childElementCount)return;
  box.innerHTML='<p>저장 정보를 불러오는 중입니다.</p>';
  try {
    const response=await fetch('/api/database'); if(!response.ok) throw Error('DB 연결 상태를 확인해 주세요.');
    const db=await response.json();
    const history=Object.values(db.history_counts||{}).reduce((sum,n)=>sum+n,0);
    box.innerHTML=`<div class="db-stats"><span>작업 버전 <b>${escapeHtml(db.revision)}</b></span><span>저장 상품 <b>${escapeHtml(db.product_count)}개</b></span><span>원본 PDF <b>${escapeHtml(db.source_name || '없음')}${db.source_count>1?' 외 '+(db.source_count-1)+'개':''}</b></span><span>원본 크기 <b>${db.source_bytes == null ? '-' : (db.source_bytes/1024/1024).toFixed(2)+' MB'}</b></span></div><h3 class="db-heading">label_workspace</h3><div class="table-wrap"><table class="db-table"><thead><tr><th>컬럼</th><th>PostgreSQL 자료형</th><th>저장 내용</th><th>NULL 허용</th></tr></thead><tbody>${db.columns.map(c=>`<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${escapeHtml(descriptions[c.name]||'추가된 컬럼')}</td><td>${c.nullable==='YES'?'허용':'불가'}</td></tr>`).join('')}</tbody></table></div><h3 class="db-heading">label_templates <small>저장된 템플릿 ${escapeHtml(db.template_count)}개</small></h3><div class="table-wrap"><table class="db-table"><thead><tr><th>컬럼</th><th>PostgreSQL 자료형</th><th>저장 내용</th><th>NULL 허용</th></tr></thead><tbody>${db.template_columns.map(c=>`<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${escapeHtml(c.name==='id'?'템플릿 식별자':descriptions[c.name]||'추가된 컬럼')}</td><td>${c.nullable==='YES'?'허용':'불가'}</td></tr>`).join('')}</tbody></table></div><h3 class="db-heading">label_source_files <small>원본 PDF ${escapeHtml(db.source_count)}개</small></h3><div class="table-wrap"><table class="db-table"><thead><tr><th>컬럼</th><th>PostgreSQL 자료형</th><th>저장 내용</th><th>NULL 허용</th></tr></thead><tbody>${db.source_columns.map(c=>`<tr><td><code>${escapeHtml(c.name)}</code></td><td>${escapeHtml(c.type)}</td><td>${escapeHtml(descriptions[c.name]||'추가된 컬럼')}</td><td>${c.nullable==='YES'?'허용':'불가'}</td></tr>`).join('')}</tbody></table></div>
      <h3 class="db-heading">label_history <small>작업 이력 ${escapeHtml(history)}건</small></h3>
      <p>상품 작업과 템플릿의 이전 버전, 가져온 파일과 추출 결과, 생성한 PDF와 편집 초안을 보관합니다.</p>
      <p>숨긴 원본 PDF ${escapeHtml(db.archived_source_count??0)}개 / 삭제한 템플릿 ${escapeHtml(db.deleted_template_count??0)}개</p>`;
  } catch(error) {box.innerHTML=`<p class="error">${escapeHtml(error.message)}</p>`;}
});
