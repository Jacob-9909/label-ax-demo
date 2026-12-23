import { IconAlertCircle, IconAlertTriangle } from '@tabler/icons-react';
import { useState } from 'react';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import type { IssueGroup, PrintPlan } from './printPlan';

function IssueLine({ group: [reason, indices], kind, id, onJump }: { group: IssueGroup; kind: 'print-error' | 'print-warning'; id: string; onJump: (i: number) => void }) {
  const { rows } = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  const Icon = kind === 'print-error' ? IconAlertCircle : IconAlertTriangle;
  if (indices.length === 1) {
    return (
      <div className={`print-issue ${kind}`}>
        <Icon size={16} stroke={1.75} aria-hidden="true" />
        <button type="button" className="link-button issue-toggle" data-jump={indices[0]} onClick={() => onJump(indices[0])}>
          <span>{reason}</span> <b>상품 보기</b>
        </button>
      </div>
    );
  }
  return (
    <div className={`print-issue ${kind}`}>
      <Icon size={16} stroke={1.75} aria-hidden="true" />
      <button type="button" className="link-button issue-toggle" aria-expanded={expanded} aria-controls={id} data-affected onClick={() => setExpanded(!expanded)}>
        <span>{reason}</span> <b>상품 {indices.length}개 {expanded ? '접기' : '보기'}</b>
      </button>
      <div id={id} className="issue-products" hidden={!expanded}>
        {indices.map(i => (
          <button type="button" key={i} className="link-button" data-jump={i} onClick={() => onJump(i)}>{rows[i].sku || rows[i].name || '상품 ' + (i + 1)}</button>
        ))}
      </div>
    </div>
  );
}

/** Why printing is blocked (errors) and what the labels will leave out (warnings), each linking to the products. */
export function PrintStatus({ plan, onJump }: { plan: PrintPlan; onJump: (i: number) => void }) {
  return (
    <div id="print-status" className="print-status" role="status">
      {plan.limit && <div className="print-issue print-error"><IconAlertCircle size={16} stroke={1.75} aria-hidden="true" /><strong>{plan.limit}</strong></div>}
      {plan.errors.map((group, n) => <IssueLine key={group[0]} group={group} kind="print-error" id={`print-error-${n}`} onJump={onJump} />)}
      {plan.warnings.map((group, n) => <IssueLine key={group[0]} group={group} kind="print-warning" id={`print-warning-${n}`} onJump={onJump} />)}
    </div>
  );
}

export function PrintSummary({ plan }: { plan: PrintPlan }) {
  return (
    <div className="print-summary" role="status">
      <span>선택한 상품 <strong>{plan.selected.length}개</strong></span>
      <span>출력 수량 <strong>{Number.isSafeInteger(plan.count) ? plan.count.toLocaleString() + '장' : '확인 필요'}</strong></span>
    </div>
  );
}
