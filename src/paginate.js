// 조판 엔진 — 원고를 판형(A4/B5/신국판) 쪽에 실제로 나눠 담는다.
// 브라우저 인쇄는 쪽번호·머리글을 자동으로 넣어 주지 않으므로, 쪽을 직접 만들고 내용을 넘겨 담는다.
// 화면 미리보기와 인쇄(PDF 저장)가 같은 쪽을 쓰므로 보이는 그대로 출력된다.
import { parseBlocks } from './md.js';
import { esc, FORMAT_SHORT } from './ui.js';

export const FORMATS = {
  A4: { key: 'A4', w: 210, h: 297, label: 'A4 · 워크북·교재' },
  B5: { key: 'B5', w: 176, h: 250, label: 'B5 · 단행본' },
  SHINGUK: { key: 'SHINGUK', w: 152, h: 225, label: '신국판 · 152×225mm' },
};
export const fmtOf = (key) => FORMATS[key] || FORMATS.A4;
const pad2 = (n) => String(n).padStart(2, '0');

function newPage(fmtKey, kind) {
  const el = document.createElement('div');
  el.className = `page page-${kind} fmt-${String(fmtKey).toLowerCase()}`;
  if (kind === 'cover') {
    el.innerHTML = '<div class="pg-cover"></div>';
  } else {
    el.innerHTML = '<div class="pg-head"><span class="pg-run-l"></span><span class="pg-run-r"></span></div>'
      + '<div class="pg-body"></div>'
      + '<div class="pg-foot"><span class="pg-org">별무리교육연구소</span><span class="pg-num"></span></div>';
  }
  return el;
}

const overflow = (body) => body.scrollHeight > body.clientHeight + 1;
const lastHeading = (body) => {
  const last = body.lastElementChild;
  if (!last || !last.classList.contains('blk')) return null;
  // 블록의 class 는 'blk blk-h3' 처럼 두 개라서, 마지막 class 만 보고 판단하면 안 된다.
  return [...last.classList].some((c) => /^blk-h[2-4]$/.test(c)) ? last : null;
};

function makeHost() {
  const host = document.createElement('div');
  host.className = 'pg-host';
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);
  return host;
}

/** 표지 한 쪽 */
export function coverEl(book) {
  const el = newPage(book.format, 'cover');
  const cv = el.querySelector('.pg-cover');
  cv.classList.add(`cv-${book.cover_color || 'cyan'}`);
  const year = new Date().getFullYear();
  cv.innerHTML = `
    <div class="cv-top">
      <span class="cv-org">${esc(book.author || '별무리교육연구소')}</span>
      <span class="cv-fmt">${FORMAT_SHORT[book.format] || 'A4'}</span>
    </div>
    <div class="cv-mid">
      <span class="cv-eyebrow">${esc(book.subject || '교재')}${book.target ? ` · ${esc(book.target)}` : ''}</span>
      <h1 class="cv-title">${esc(book.title || '제목 없는 교재')}</h1>
      ${book.subtitle ? `<p class="cv-sub">${esc(book.subtitle)}</p>` : ''}
      <span class="cv-rule"></span>
    </div>
    <div class="cv-art" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="cv-bot"><span>별무리학교</span><span>${year}</span></div>`;
  return el;
}

function openerHtml(chapter, no) {
  return `<div class="ch-open">
    <span class="ch-no">단원 ${pad2(no)}</span>
    <h2 class="ch-title">${esc(chapter.title || '제목 없는 단원')}</h2>
    ${chapter.summary ? `<p class="ch-sum">${esc(chapter.summary)}</p>` : ''}
    <span class="ch-rule"></span>
  </div>`;
}

function startPage(host, fmtKey, chapter) {
  const page = newPage(fmtKey, 'body');
  page.dataset.chapterTitle = chapter?.title || '';
  host.append(page);
  return page;
}

/** 한 단원을 쪽에 나눠 담는다 */
function fillChapter(host, fmtKey, chapter, no) {
  const pages = [];
  let page = startPage(host, fmtKey, chapter);
  pages.push(page);
  page.classList.add('ch-open-page');
  let body = page.querySelector('.pg-body');
  body.innerHTML = openerHtml(chapter, no);

  const blocks = parseBlocks(chapter.body || '');
  for (const b of blocks) {
    const node = document.createElement('div');
    node.className = `blk blk-${b.tag}`;
    node.innerHTML = b.html;
    body.append(node);
    if (!overflow(body)) continue;

    // 넘치면 이 블록을 다음 쪽으로 (쪽 맨 아래 제목은 함께 옮긴다)
    body.removeChild(node);
    const heading = lastHeading(body);
    if (heading) body.removeChild(heading);
    page = startPage(host, fmtKey, chapter);
    pages.push(page);
    body = page.querySelector('.pg-body');
    if (heading) body.append(heading);
    body.append(node);
    // 한 블록이 한 쪽보다 큰 경우 — 잘라내지 않고 넘침 허용 표시
    if (overflow(body)) node.classList.add('blk-over');
  }

  // 내용이 하나도 없는 쪽(제목만 있는 쪽)은 그대로 둔다 — 단원 첫 쪽은 원래 제목 쪽이다.
  return pages;
}

function tocRow(e) {
  const row = document.createElement('div');
  row.className = 'toc-row';
  row.innerHTML = `<span class="toc-no">${pad2(e.no)}</span><span class="toc-t">${esc(e.title)}</span><span class="toc-lead"></span><span class="toc-p">${e.page ?? ''}</span>`;
  return row;
}

function buildTocPages(host, fmtKey, book, entries) {
  const pages = [];
  let page = newPage(fmtKey, 'toc');
  host.append(page);
  pages.push(page);
  let body = page.querySelector('.pg-body');
  body.classList.add('toc');
  body.innerHTML = `<div class="toc-head"><span class="toc-eyebrow">CONTENTS</span><h2>목차</h2>${book.subtitle ? `<p class="toc-sub">${esc(book.subtitle)}</p>` : ''}</div>`;

  for (const e of entries) {
    const row = tocRow(e);
    body.append(row);
    if (overflow(body)) {
      body.removeChild(row);
      page = newPage(fmtKey, 'toc');
      host.append(page);
      pages.push(page);
      body = page.querySelector('.pg-body');
      body.classList.add('toc', 'toc-cont');
      body.innerHTML = '<div class="toc-head small"><h2>목차</h2></div>';
      body.append(row);
    }
  }
  return pages;
}

function setNum(page, n) {
  const el = page.querySelector('.pg-num');
  if (el) el.textContent = String(n);
}
function setOrg(page, org) {
  const el = page.querySelector('.pg-org');
  if (el) el.textContent = org || '별무리교육연구소';
}
function setRuns(page, left, right) {
  const l = page.querySelector('.pg-run-l');
  const r = page.querySelector('.pg-run-r');
  if (l) l.textContent = left || '';
  if (r) r.textContent = right || '';
}

/** 책 전체를 쪽 배열로 만든다: [표지, 목차…, 본문…] */
export function buildBookPages(book, chapters) {
  const fmtKey = fmtOf(book.format).key;
  const host = makeHost();
  try {
    const cover = coverEl(book);
    const list = (chapters || []).filter((c) => c);
    const starts = [];
    const bodyPages = [];
    list.forEach((ch, i) => {
      const pages = fillChapter(host, fmtKey, ch, i + 1);
      starts.push({ no: i + 1, title: ch.title || '제목 없는 단원', index: bodyPages.length });
      bodyPages.push(...pages);
    });

    let tocPages = [];
    let front = 1;
    for (let k = 0; k < 3; k++) {
      const entries = starts.map((s) => ({ ...s, page: front + s.index + 1 }));
      tocPages = buildTocPages(host, fmtKey, book, entries);
      if (tocPages.length === front) break;
      front = tocPages.length;
    }

    tocPages.forEach((p, i) => { setNum(p, i + 1); setOrg(p, book.author); setRuns(p, book.title || '', '목차'); });
    bodyPages.forEach((p, i) => { setNum(p, front + i + 1); setOrg(p, book.author); setRuns(p, book.title || '', p.dataset.chapterTitle || ''); });

    return {
      pages: [cover, ...tocPages, ...bodyPages],
      frontPages: front,
      total: 1 + tocPages.length + bodyPages.length,
      chapters: starts.map((s) => ({ ...s, page: front + s.index + 1 })),
    };
  } finally {
    host.remove();
  }
}

/** 미리보기 — 만든 쪽을 그대로 붙인다(확대/축소는 CSS 클래스) */
export function renderPreview(container, book, chapters) {
  const { pages, total } = buildBookPages(book, chapters);
  container.replaceChildren(...pages);
  container.className = `pv-inner pv-book zoom-${String(book.format || 'A4').toLowerCase()}`;
  return total;
}

// 인쇄할 종이 크기를 CSS 규칙으로 바꾼다 (@page). CSSOM 으로 넣으므로 CSP 인라인 스타일 규칙에 걸리지 않는다.
let insertedRule = null;
export function setPageSize(format) {
  const f = fmtOf(format);
  try {
    const sheet = [...document.styleSheets].find((s) => {
      try { return Boolean(s.href) && new URL(s.href, location.href).origin === location.origin && s.cssRules; } catch { return false; }
    });
    if (!sheet) return false;
    if (insertedRule && insertedRule.sheet === sheet) {
      try { sheet.deleteRule(insertedRule.index); } catch { /* 규칙이 이미 바뀌었을 수 있다 */ }
      insertedRule = null;
    }
    const index = sheet.cssRules.length;
    sheet.insertRule(`@page { size: ${f.w}mm ${f.h}mm; margin: 0; }`, index);
    insertedRule = { sheet, index };
    return true;
  } catch {
    return false;
  }
}

/** 인쇄용 PDF 저장 — 인쇄 대화상자를 연다(용지 크기는 판형에 맞춘다) */
export function printBook(book, chapters) {
  const root = document.getElementById('print-root');
  if (!root) return null;
  const built = buildBookPages(book, chapters);
  root.replaceChildren(...built.pages);
  setPageSize(book.format);
  const oldTitle = document.title;
  document.title = book.title || oldTitle;
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    document.title = oldTitle;
    document.removeEventListener('afterprint', done);
    setTimeout(() => { if (!document.body.classList.contains('printing')) root.replaceChildren(); }, 400);
  };
  document.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 80);
  return built;
}
