import { IconAlertCircle, IconPaperclip, IconTicket, IconX } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
import { errorMessage } from '@/lib/api';
import { PRIORITIES, PRIORITY_KEYS, SCREENSHOT_ERROR, screenshotAllowed, screenshotBase64, type NewTicket, type TicketKind, type TicketPriority } from './tickets';

interface Props {
  open: boolean;
  /** Blocks attachment changes and a second submit while any ticket request runs. */
  pending: boolean;
  onClose: () => void;
  /** POST the ticket; throws with the server's message on failure. */
  create: (ticket: NewTicket) => Promise<void>;
  /** Called after a successful create, once the form is reset and closed. */
  onCreated: () => void;
}

interface Attachment { file: File; url: string }

/** 개선 요청 등록: kind, title, description and one optional screenshot (pasted or chosen). */
export function TicketDialog({ open, pending, onClose, create, onCreated }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
      titleRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev?.isConnected) requestAnimationFrame(() => prev.focus({ preventScroll: true }));
    }
  }, [open]);

  const handleClose = () => {
    onClose();
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev?.isConnected) requestAnimationFrame(() => prev.focus({ preventScroll: true }));
  };

  const trapFocus = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab' || !ref.current) return;
    const nodes = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === ref.current) ref.current?.close();
  };

  // Release the preview URL when it is replaced or the page unmounts.
  useEffect(() => () => { if (attachment) URL.revokeObjectURL(attachment.url); }, [attachment]);

  function attach(file: File | null) {
    if (file && !screenshotAllowed(file)) {
      setError(SCREENSHOT_ERROR);
      return;
    }
    setAttachment(file ? { file, url: URL.createObjectURL(file) } : null);
    setError('');
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const item = Array.from(event.clipboardData?.items ?? []).find(entry => entry.kind === 'file' && entry.type.startsWith('image/'));
    const file = item?.getAsFile();
    if (!file) return;
    // Pasting an image alone should not also insert its file name as text.
    if (!event.clipboardData.getData('text/plain')) event.preventDefault();
    if (!pending) attach(file);
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!pending && file) attach(file);
    event.target.value = '';
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || submitting) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setSubmitting(true);
    setError('');
    try {
      const ticket: NewTicket = {
        kind: String(data.get('kind')) as TicketKind,
        priority: String(data.get('priority') ?? 'normal') as TicketPriority,
        title: String(data.get('title') ?? ''),
        description: String(data.get('description') ?? ''),
      };
      if (attachment) ticket.screenshot = await screenshotBase64(attachment.file);
      await create(ticket);
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
      return;
    }
    setSubmitting(false);
    setAttachment(null);
    form.reset();
    onClose();
    onCreated();
  }

  return (
    <dialog ref={ref} className="dialog ticket-dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClose={handleClose} onKeyDown={trapFocus} onClick={onBackdropClick}>
      <form className="dialog-content" onSubmit={submit}>
        <button type="button" className="btn btn-quiet btn-icon dialog-close" aria-label="닫기" onClick={onClose}>
          <IconX size={18} stroke={1.75} aria-hidden="true" />
        </button>
        <div className="dialog-heading">
          <span className="dialog-heading-icon" aria-hidden="true">
            <IconTicket size={18} stroke={1.75} />
          </span>
          <h2 id={`${id}-title`}>개선 요청 등록</h2>
        </div>
        <div className="ticket-form-row">
          <label className="field">
            <span className="field-label">유형</span>
            <select name="kind" defaultValue="bug">
              <option value="bug">버그</option>
              <option value="improvement">개선</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">중요도</span>
            <select name="priority" defaultValue="normal">
              {PRIORITY_KEYS.map(value => <option key={value} value={value}>{PRIORITIES[value]}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          <span className="field-label">제목</span>
          <input ref={titleRef} name="title" maxLength={120} required />
        </label>
        <label className="field">
          <span className="field-label">내용</span>
          <textarea name="description" rows={5} maxLength={4000} required aria-describedby={`${id}-hint`}
            placeholder="오류가 난 화면과 재현 순서 또는 바라는 동작을 적어 주세요." onPaste={paste} />
        </label>
        <div className="ticket-attachment">
          <p className="field-hint" id={`${id}-hint`}>내용 칸에 스크린샷을 붙여넣거나 파일을 선택하세요. PNG, JPEG, WebP 1장, 최대 5MB.</p>
          {attachment && (
            <div className="ticket-preview">
              <img src={attachment.url} alt="첨부할 스크린샷" />
            </div>
          )}
          <div className="button-row">
            <label className="btn btn-sm ticket-file">
              <IconPaperclip size={16} stroke={1.75} aria-hidden="true" />스크린샷 파일 선택
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={choose} className="sr-only" />
            </label>
            {attachment && (
              <button type="button" className="btn btn-sm" onClick={() => { if (!pending) attach(null); }}>
                <IconX size={16} stroke={1.75} aria-hidden="true" />이미지 빼기
              </button>
            )}
          </div>
        </div>
        {error && (
          <div className="notice notice-error" role="alert">
            <IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />{error}
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>취소</button>
          <button className="btn btn-primary" disabled={submitting}>
            {submitting && <span className="spinner" aria-hidden="true" />}등록
          </button>
        </div>
      </form>
    </dialog>
  );
}
