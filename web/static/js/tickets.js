'use strict';

const statuses = {open:'접수', in_progress:'진행 중', planned:'반영 예정', deployed:'배포 완료'};
const kinds = {bug:'버그', improvement:'개선'};
const get = id => document.getElementById(id);
const list = get('ticket-list'), status = get('ticket-status');
const dialog = get('ticket-dialog'), form = get('ticket-form');
const date = new Intl.DateTimeFormat('ko-KR', {dateStyle:'short'});
let user, tickets = [], pending = false;

async function request(url, method = 'GET', data) {
  const response = await fetch(url, {
    method,
    headers: {'Content-Type':'application/json', ...(user ? {'X-Label-User':user.id} : {})},
    body: data && JSON.stringify(data)
  });
  if (response.status === 401) location.replace('/login');
  const result = await response.json();
  if (!response.ok) throw Error(typeof result.detail === 'string' ? result.detail : '요청을 처리하지 못했습니다.');
  return result;
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

const imageInput = get('ticket-image');
const imagePreview = get('ticket-image-preview');
const formError = get('ticket-form-error');
let screenshot, previewUrl;

function setScreenshot(file) {
  if (file && (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)) {
    formError.textContent = 'PNG, JPEG, WebP 이미지 1장을 5MB 이하로 첨부하세요.';
    return;
  }
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  screenshot = file;
  previewUrl = file ? URL.createObjectURL(file) : '';
  imagePreview.querySelector('img')?.remove();
  if (previewUrl) {
    const image = node('img');
    image.alt = '첨부할 스크린샷';
    image.src = previewUrl;
    imagePreview.prepend(image);
  }
  imagePreview.hidden = !file;
  formError.textContent = '';
}

form.elements.description.addEventListener('paste', event => {
  const item = Array.from(event.clipboardData?.items ?? []).find(item =>
    item.kind === 'file' && item.type.startsWith('image/'));
  const file = item?.getAsFile();
  if (!file) return;
  if (!event.clipboardData.getData('text/plain')) event.preventDefault();
  if (!pending) setScreenshot(file);
});
imageInput.addEventListener('change', () => {
  if (!pending && imageInput.files[0]) setScreenshot(imageInput.files[0]);
  imageInput.value = '';
});
get('ticket-image-remove').addEventListener('click', () => {
  if (!pending) setScreenshot(null);
});

function screenshotBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(Error('스크린샷을 읽지 못했습니다. 파일을 다시 선택하세요.'));
    reader.readAsDataURL(file);
  });
}

function renderTickets() {
  const filter = get('ticket-filter').value;
  const visible = tickets.filter(ticket => !filter || ticket.status === filter);
  list.replaceChildren(...visible.map(ticket => {
    const details = document.createElement('details');
    details.className = 'ticket-entry';
    const summary = document.createElement('summary');
    summary.append(node('small', '#' + ticket.id), node('span', kinds[ticket.kind], 'ticket-kind'),
      node('strong', ticket.title), node('span', statuses[ticket.status], 'ticket-state state-' + ticket.status));
    const content = document.createElement('div');
    content.className = 'ticket-content';
    content.append(node('small', ticket.username + ' / 등록 ' + date.format(new Date(ticket.created_at)) +
      ' / 갱신 ' + date.format(new Date(ticket.updated_at))), node('p', ticket.description));
    if (ticket.has_screenshot) {
      const url = '/api/tickets/' + ticket.id + '/screenshot';
      const link = node('a', '', 'ticket-screenshot');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      const image = node('img');
      image.alt = '첨부 스크린샷 원본 열기';
      image.loading = 'lazy';
      image.src = url;
      link.append(image);
      content.append(link);
    }
    if (user.is_admin) {
      const label = node('label', '상태 변경 ');
      const select = document.createElement('select');
      for (const [value, text] of Object.entries(statuses)) select.add(new Option(text, value));
      select.value = ticket.status;
      select.addEventListener('change', async () => {
        if (pending) { select.value = ticket.status; return; }
        pending = select.disabled = true;
        get('ticket-refresh').disabled = true;
        try {
          Object.assign(ticket, await request('/api/tickets/' + ticket.id, 'PATCH', {
            status:select.value, previous_status:ticket.status
          }));
          summary.lastElementChild.textContent = statuses[ticket.status];
          summary.lastElementChild.className = 'ticket-state state-' + ticket.status;
          content.firstElementChild.textContent = ticket.username + ' / 등록 ' + date.format(new Date(ticket.created_at)) +
            ' / 갱신 ' + date.format(new Date(ticket.updated_at));
          if (filter && ticket.status !== filter) renderTickets();
          status.textContent = '#' + ticket.id + ' 상태를 변경했습니다.';
        } catch (error) {
          select.value = ticket.status;
          status.textContent = error.message;
        } finally {
          pending = select.disabled = get('ticket-refresh').disabled = false;
        }
      });
      label.append(select);
      const remove = node('button', '삭제', 'btn ticket-delete');
      remove.type = 'button';
      remove.setAttribute('aria-label', '#' + ticket.id + ' 개선 요청 삭제');
      remove.addEventListener('click', async () => {
        if (pending || !window.confirm('#' + ticket.id + ' ' + ticket.title +
          '을(를) 삭제할까요? 삭제한 요청은 복구할 수 없습니다.')) return;
        const refreshButton = get('ticket-refresh');
        pending = remove.disabled = select.disabled = refreshButton.disabled = true;
        try {
          await request('/api/tickets/' + ticket.id, 'DELETE');
          tickets = tickets.filter(item => item.id !== ticket.id);
          renderTickets();
          status.textContent = '#' + ticket.id + ' 개선 요청을 삭제했습니다.';
        } catch (error) {
          status.textContent = error.message;
        } finally {
          pending = remove.disabled = select.disabled = refreshButton.disabled = false;
          if (!remove.isConnected) refreshButton.focus();
        }
      });
      const controls = node('div', '', 'ticket-entry-actions');
      controls.append(label, remove);
      content.append(controls);
    }
    details.append(summary, content);
    return details;
  }));
  if (!visible.length) list.append(node('p', '표시할 요청이 없습니다.', 'ticket-empty'));
}

async function refresh(message = '') {
  if (pending) return;
  pending = get('ticket-refresh').disabled = true;
  try {
    tickets = await request('/api/tickets');
    renderTickets();
    status.textContent = message;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    pending = get('ticket-refresh').disabled = false;
  }
}

get('ticket-filter').addEventListener('change', renderTickets);
get('ticket-refresh').addEventListener('click', () => refresh());
get('ticket-new').addEventListener('click', () => dialog.showModal());
get('ticket-cancel').addEventListener('click', () => dialog.close());
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (pending) return;
  const submit = event.submitter;
  const errorText = get('ticket-form-error');
  pending = submit.disabled = true;
  errorText.textContent = '';
  try {
    const payload = Object.fromEntries(new FormData(form));
    if (screenshot) payload.screenshot = await screenshotBase64(screenshot);
    await request('/api/tickets', 'POST', payload);
    setScreenshot(null);
    form.reset();
    dialog.close();
    get('ticket-filter').value = '';
  } catch (error) {
    errorText.textContent = error.message;
    return;
  } finally {
    pending = submit.disabled = false;
  }
  await refresh('요청을 등록했습니다.');
});

(async () => {
  try {
    user = (await request('/api/session')).user;
    if (!user) { location.replace('/login'); return; }
    await refresh();
    get('ticket-new').disabled = false;
  } catch (error) {
    status.textContent = error.message;
  }
})();
