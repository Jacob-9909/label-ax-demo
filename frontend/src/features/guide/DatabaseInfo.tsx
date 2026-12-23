import { useState, type SyntheticEvent } from 'react';
import { ApiError, errorMessage, getJson } from '@/lib/api';

interface Column { name: string; type: string; nullable: 'YES' | 'NO' }

/** GET /api/database: storage layout and counts for the signed-in user's workspace. */
interface DatabaseSummary {
  columns: Column[];
  template_columns: Column[];
  source_columns: Column[];
  template_count: number;
  source_count: number;
  history_counts: Record<string, number> | null;
  archived_source_count: number | null;
  deleted_template_count: number | null;
  revision: number;
  product_count: number;
  source_name: string | null;
  source_bytes: number | null;
}

const DESCRIPTIONS: Record<string, string> = {
  id: '각 테이블의 식별자', user_id: '소유한 사용자 번호', revision: '동시 수정 충돌을 막는 버전',
  products: '상품 정보, 이미지, 상품별 규격을 담은 JSON 배열', source_name: '가져온 원본 PDF 파일명',
  source_pdf: '원본 PDF 바이너리', updated_at: '최근 저장 시각', layout: '규격과 글자 크기',
  deleted_at: '목록에서 숨긴 시각', replaced_at: '작업을 교체한 시각',
  vendor: '업체명', name: '파일명 또는 템플릿 이름', position: '원본 PDF의 순서', data: '원본 PDF 바이너리',
};

function ColumnTable({ columns, describe }: { columns: Column[]; describe?: (name: string) => string | undefined }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr><th scope="col">컬럼</th><th scope="col">PostgreSQL 자료형</th><th scope="col">저장 내용</th><th scope="col">NULL 허용</th></tr></thead>
        <tbody>
          {columns.map(column => (
            <tr key={column.name}>
              <td><code>{column.name}</code></td>
              <td>{column.type}</td>
              <td>{describe?.(column.name) ?? DESCRIPTIONS[column.name] ?? '추가된 컬럼'}</td>
              <td>{column.nullable === 'YES' ? '허용' : '불가'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Summary({ db }: { db: DatabaseSummary }) {
  const history = Object.values(db.history_counts ?? {}).reduce((sum, n) => sum + n, 0);
  const source = (db.source_name || '없음') + (db.source_count > 1 ? ` 외 ${db.source_count - 1}개` : '');
  return (
    <>
      <div className="metric-strip db-stats">
        <span className="metric">작업 버전 <strong>{db.revision}</strong></span>
        <span className="metric">저장 상품 <strong>{db.product_count}<small>개</small></strong></span>
        <span className="metric">원본 PDF <strong className="db-source">{source}</strong></span>
        <span className="metric">원본 크기 <strong>{db.source_bytes == null ? '-' : `${(db.source_bytes / 1024 / 1024).toFixed(2)} MB`}</strong></span>
      </div>
      <h3 className="db-heading">label_workspace</h3>
      <ColumnTable columns={db.columns ?? []} />
      <h3 className="db-heading">label_templates <small>저장된 템플릿 {db.template_count}개</small></h3>
      <ColumnTable columns={db.template_columns ?? []} describe={name => (name === 'id' ? '템플릿 식별자' : undefined)} />
      <h3 className="db-heading">label_source_files <small>원본 PDF {db.source_count}개</small></h3>
      <ColumnTable columns={db.source_columns ?? []} />
      <h3 className="db-heading">label_history <small>작업 이력 {history}건</small></h3>
      <p>상품 작업과 템플릿의 이전 버전, 가져온 파일과 추출 결과, 생성한 PDF와 편집 초안을 보관합니다.</p>
      <p>숨긴 원본 PDF {db.archived_source_count ?? 0}개 / 삭제한 템플릿 {db.deleted_template_count ?? 0}개</p>
    </>
  );
}

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; db: DatabaseSummary } | { kind: 'error'; message: string };

/** 저장 구조 및 현재 작업 정보: loaded the first time the disclosure opens. */
export function DatabaseInfo() {
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function toggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open || state.kind === 'loading' || state.kind === 'ready') return;
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'ready', db: await getJson<DatabaseSummary>('/api/database') });
    } catch (err) {
      setState({ kind: 'error', message: err instanceof ApiError ? 'DB 연결 상태를 확인해 주세요.' : errorMessage(err) });
    }
  }

  return (
    <details className="guide-db disclosure" id="database-guide" onToggle={toggle}>
      <summary>저장 구조 및 현재 작업 정보</summary>
      <div className="guide-db-body" aria-live="polite">
        {state.kind === 'loading' && <p className="loading-block"><span className="spinner" aria-hidden="true" />저장 정보를 불러오는 중입니다.</p>}
        {state.kind === 'error' && <p className="notice notice-error">{state.message}</p>}
        {state.kind === 'ready' && <Summary db={state.db} />}
      </div>
    </details>
  );
}
