import { useId } from 'react';
import { SORT_OPTIONS, type SortKey } from '@/features/workspace/products';

/** 정렬 select used above the product table and the print target list. */
export function SortControl({ value, onChange }: { value: SortKey; onChange: (value: SortKey) => void }) {
  const id = useId();
  return (
    <div className="sort-control">
      <label htmlFor={id}>정렬</label>
      <select id={id} className="select" data-sort value={value} onChange={e => onChange(e.target.value as SortKey)}>
        {SORT_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
  );
}
