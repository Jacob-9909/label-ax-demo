import { useState } from 'react';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { labelGroups } from './printPlan';

/** 같은 라벨 양식을 쓸 상품 묶기: suggest groups of products that can share one template. */
export function GroupPanel({ applyTemplate }: { applyTemplate: (indices: number[], id: string) => Promise<boolean> }) {
  const { rows, templates } = useWorkspace();
  const [choice, setChoice] = useState<Record<number, string>>({});
  const groups = labelGroups(rows);

  return (
    <details className="disclosure assist-panel group-panel">
      <summary>같은 라벨 양식을 쓸 상품 묶기</summary>
      <div className="group-body">
        <p className="text-muted">원산지, 사용 연령, KC 대상 여부와 채워진 표시 항목이 같은 상품입니다. 적용 전에 상품 구성을 확인하세요.</p>
        {groups.length ? groups.map((group, index) => {
          const selected = choice[index] ?? String(templates[0]?.id ?? '');
          return (
            <div className="group-option" key={group.join(',')}>
              <strong>{group.length}개 상품</strong>
              <ul>{group.map(i => <li key={i}>{rows[i].sku} / {rows[i].name}</li>)}</ul>
              {templates.length ? (
                <div className="group-apply">
                  <label className="sort-control">적용할 템플릿{' '}
                    <select className="select" value={selected} onChange={e => setChoice({ ...choice, [index]: e.target.value })}>
                      {templates.map(t => <option key={t.id} value={t.id}>{t.vendor} / {t.name}</option>)}
                    </select>
                  </label>
                  <button type="button" className="btn" data-apply-group={index} onClick={() => void applyTemplate(group, selected)}>묶음에 적용</button>
                </div>
              ) : <p className="text-muted">템플릿 디자인에서 양식을 저장하면 묶음에 적용할 수 있습니다.</p>}
            </div>
          );
        }) : <p className="text-muted">조건이 같은 상품 묶음이 없습니다.</p>}
      </div>
    </details>
  );
}
