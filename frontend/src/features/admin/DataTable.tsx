import type { ReactNode } from 'react';
import { EMPTY_TEXT } from './format';

export interface Column {
  heading: string;
  /** Right-align numbers */
  numeric?: boolean;
}

interface Props {
  caption: string;
  columns: (string | Column)[];
  rows: ReactNode[][];
  empty?: string;
  className?: string;
}

/** Scrollable numeric table: the text alternative for each chart. */
export function DataTable({ caption, columns, rows, empty = EMPTY_TEXT, className }: Props) {
  if (!rows.length) return <p className="admin-empty">{empty}</p>;
  const cols = columns.map(c => (typeof c === 'string' ? { heading: c } : c));
  return (
    <div className={'table-wrap admin-table' + (className ? ' ' + className : '')} role="region" aria-label={caption} tabIndex={0}>
      <table className="data-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{cols.map((c, i) => <th key={i} scope="col" className={c.numeric ? 'num' : undefined}>{c.heading}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>{row.map((value, i) => <td key={i} className={cols[i]?.numeric ? 'num' : undefined}>{value}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
