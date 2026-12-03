// 화면 도우미 — escape, 알림(toast), 확인 창, 내려받기
export const PREFIX = 'book-studio:';

export function esc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let toastTimer = null;
export function toast(message, kind = 'ok') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'bad' ? 5200 : 3200);
}

const modalRoot = () => document.getElementById('modal-root');

/** 모달 열기. 반환값: { close } — body는 HTML 문자열 또는 요소 */
export function openModal({ title, body, wide = false, onClose = null }) {
  const root = modalRoot();
  root.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `
    <div class="modal-back" data-act="close"></div>
    <section class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="modal-head"><h2>${esc(title)}</h2><button type="button" class="btn small ghost" data-act="close" aria-label="닫기">✕</button></header>
      <div class="modal-body"></div>
    </section>`;
  const bodyEl = wrap.querySelector('.modal-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.append(body);
  root.append(wrap);

  const close = () => {
    root.replaceChildren();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-act="close"]')) close(); });
  setTimeout(() => wrap.querySelector('input, textarea, button')?.focus(), 30);
  return { close, body: bodyEl, wrap };
}

/** 확인 창 — true/false */
export function confirmBox(message, { okText = '확인', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      m.close();
      resolve(value);
    };
    const m = openModal({
      title: '확인',
      body: `<p class="modal-text">${esc(message)}</p>
        <div class="modal-actions"><button type="button" class="btn" data-x="no">취소</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-x="yes">${esc(okText)}</button></div>`,
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
    const root = modalRoot();
    root.querySelector('[data-x="no"]')?.addEventListener('click', () => finish(false));
    root.querySelector('[data-x="yes"]')?.addEventListener('click', () => finish(true));
  });
}

/** 글자 수 (공백 포함) */
export function textLength(s) {
  return String(s ?? '').replace(/\s/g, '').length;
}

/** 상대 시간 (방금 전 / 3분 전 / 어제 …) */
export function since(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const d = Date.now() - t;
  if (d < 60_000) return '방금 전';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}분 전`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}시간 전`;
  if (d < 7 * 86_400_000) return `${Math.floor(d / 86_400_000)}일 전`;
  const dt = new Date(iso);
  return `${dt.getFullYear()}.${String(dt.getMonth() + 1).padStart(2, '0')}.${String(dt.getDate()).padStart(2, '0')}`;
}

/** 파일 내려받기 (Blob) */
export function download(name, text, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 파일 이름에 쓸 수 있게 */
export function safeName(s, fallback = '교재') {
  const t = String(s ?? '').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').trim().replace(/\s+/g, ' ');
  return (t || fallback).slice(0, 80);
}

export const FORMAT_LABEL = { A4: 'A4 (210×297mm)', B5: 'B5 (176×250mm)', SHINGUK: '신국판 (152×225mm)' };
export const FORMAT_SHORT = { A4: 'A4', B5: 'B5', SHINGUK: '신국판' };
export const STATUS_LABEL = { draft: '초안', review: '검토 중', done: '완료' };
export const COLOR_LABEL = { cyan: '하늘', yellow: '노랑', green: '초록', coral: '주황', purple: '보라' };
