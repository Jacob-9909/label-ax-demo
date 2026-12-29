import { IconArchive, IconDownload, IconFileTypePdf } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { errorMessage, getJson } from '@/lib/api';
import './printing.css';

interface ArchivedPrint {
  id: number;
  name: string | null;
  recorded_at: string;
  products: string | null;
  labels: string | null;
  product_name: string | null;
  has_image: boolean;
}

const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeStyle: 'short' });

export function ArchivePage() {
  const [items, setItems] = useState<ArchivedPrint[]>([]);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const request = new AbortController();
    getJson<ArchivedPrint[]>('/api/print-archive', { signal: request.signal })
      .then(rows => { setItems(rows); setMore(rows.length === 24); })
      .catch(err => { if (!request.signal.aborted) setError(errorMessage(err)); })
      .finally(() => { if (!request.signal.aborted) setPending(false); });
    return () => request.abort();
  }, []);

  async function loadMore() {
    setPending(true);
    setError('');
    try {
      const rows = await getJson<ArchivedPrint[]>(`/api/print-archive?before=${items.at(-1)?.id}`);
      setItems(current => [...current, ...rows]);
      setMore(rows.length === 24);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="print-archive">
      <div className="page-head"><h2 className="page-title section-title" tabIndex={-1}><IconArchive size={20} stroke={1.75} aria-hidden="true" />작업 저장소</h2></div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {items.length > 0 && <ul className="archive-grid">
        {items.map(item => (
          <li key={item.id} className="archive-card panel">
            <div className="archive-cover">
              {item.has_image
                ? <img src={`/api/print-archive/${item.id}/image`} alt={item.product_name ?? '대표 상품'} loading="lazy" />
                : (
                  <span className="archive-cover-placeholder">
                    <IconFileTypePdf size={24} stroke={1.75} aria-hidden="true" />
                    <span>{item.product_name || '라벨 PDF'}</span>
                  </span>
                )}
            </div>
            <div className="archive-body">
              <time dateTime={item.recorded_at}>{date.format(new Date(item.recorded_at))}</time>
              <strong>{item.name || 'labels.pdf'}</strong>
              <span>{[item.products && `상품 ${Number(item.products).toLocaleString('ko-KR')}건`, item.labels && `라벨 ${Number(item.labels).toLocaleString('ko-KR')}장`].filter(Boolean).join(' / ')}</span>
              <a className="btn btn-sm" href={`/api/print-archive/${item.id}/pdf`}>
                <IconDownload size={14} stroke={1.75} aria-hidden="true" />PDF 다운로드
              </a>
            </div>
          </li>
        ))}
      </ul>}
      {pending && <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />작업을 불러오는 중입니다.</div>}
      {!pending && !error && items.length === 0 && <div className="empty-state">
        <IconArchive size={24} stroke={1.75} aria-hidden="true" />
        <p>생성한 라벨 PDF가 여기에 저장됩니다.</p>
        <Link className="btn btn-primary" to="/labels">라벨 인쇄로 이동</Link>
      </div>}
      {more && <button className="btn" type="button" disabled={pending} onClick={() => void loadMore()}>이전 작업 더 보기</button>}
    </section>
  );
}
