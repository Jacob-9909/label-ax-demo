import { IconHistory } from '@tabler/icons-react';
import { useId } from 'react';
import { ACTION_LABELS, type Account, type ActivityEvent } from './accounts';

interface Props {
  events: ActivityEvent[] | null;
  /** Options for the worker filter (admins). */
  accounts: Account[] | null;
  filter: string;
  onFilter: (userId: string) => void;
  showFilter: boolean;
}

/** 최근 작업 이력: the latest 100 events (one's own, or everyone's for admins). */
export function ActivitySection({ events, accounts, filter, onFilter, showFilter }: Props) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={`${id}-title`}>
      <div className="panel-head">
        <h2 id={`${id}-title`} className="section-title"><IconHistory size={20} stroke={1.75} aria-hidden="true" />최근 작업 이력</h2>
        {showFilter && (
          <select className="select activity-filter" aria-label="작업자" value={filter} onChange={event => onFilter(event.target.value)}>
            <option value="">전체 작업자</option>
            {accounts?.map(account => <option key={account.id} value={String(account.id)}>{account.username}</option>)}
          </select>
        )}
      </div>
      <div className="panel-body">
        {events === null && <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />불러오는 중입니다.</div>}
        {events?.length === 0 && <p className="account-empty">아직 작업 이력이 없습니다.</p>}
        {!!events?.length && (
          <ul className="account-list activity-list">
            {events.map(event => {
              const label = ACTION_LABELS[event.kind] ?? event.kind;
              return (
                <li key={event.id}>
                  <b>{event.username || '기록 없음'}</b>
                  <span>{event.target ? `${label} / ${event.target}` : label}</span>
                  <time dateTime={event.recorded_at}>{new Date(event.recorded_at).toLocaleString('ko-KR')}</time>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
