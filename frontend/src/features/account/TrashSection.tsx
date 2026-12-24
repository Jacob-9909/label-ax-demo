import { IconRestore, IconTrash } from '@tabler/icons-react';
import { useId } from 'react';
import { ActionButton } from './ActionButton';
import type { TrashItem } from './accounts';

interface Props {
  items: TrashItem[] | null;
  restore: (item: TrashItem) => Promise<void>;
}

/** 삭제한 템플릿: the signed-in user's deleted templates, each with a restore button. */
export function TrashSection({ items, restore }: Props) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={`${id}-title`}>
      <div className="panel-head">
        <h2 id={`${id}-title`} className="section-title"><IconTrash size={20} stroke={1.75} aria-hidden="true" />삭제한 템플릿</h2>
      </div>
      <div className="panel-body">
        {items === null && <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />불러오는 중입니다.</div>}
        {items?.length === 0 && <p className="account-empty">삭제한 템플릿이 없습니다.</p>}
        {!!items?.length && (
          <ul className="account-list trash-list">
            {items.map(item => (
              <li key={item.id}>
                <span className="trash-name truncate-1" title={`${item.vendor} / ${item.name}`}>{item.vendor} / {item.name}</span>
                <time dateTime={item.deleted_at}>{new Date(item.deleted_at).toLocaleDateString('ko-KR')}</time>
                <ActionButton action={() => restore(item)} aria-label={`${item.vendor} / ${item.name} 템플릿 복원`}>
                  <IconRestore size={16} stroke={1.75} aria-hidden="true" />복원
                </ActionButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
