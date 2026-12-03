// 책장 — 우리 학교 교재 목록
import { listBooks, chapterStats } from './books.js';
import { bookFormModal, sampleFlow } from './bookform.js';
import { esc, since, FORMAT_SHORT } from './ui.js';
import { loginWithGoogle } from './auth.js';

function bookCard(book, stat, me) {
  const chapters = stat?.total ?? 0;
  return `
  <article class="book-card" data-book="${book.id}">
    <button class="book-open" data-open="${book.id}" aria-label="${esc(book.title)} 열기">
      <span class="bc-cover cv-${esc(book.cover_color || 'cyan')}">
        <span class="bc-org">${esc(book.author || '별무리교육연구소')}</span>
        <span class="bc-title">${esc(book.title)}</span>
        ${book.subtitle ? `<span class="bc-sub">${esc(book.subtitle)}</span>` : ''}
        <span class="bc-fmt">${FORMAT_SHORT[book.format] || 'A4'}</span>
      </span>
    </button>
    <div class="bc-body">
      <h3 class="bc-name">${esc(book.title)}</h3>
      <p class="bc-meta">
        <span class="chip tiny">${FORMAT_SHORT[book.format] || 'A4'}</span>
        <span class="chip tiny soft">단원 ${chapters}</span>
        ${book.is_public ? '<span class="chip tiny yellow">공개</span>' : '<span class="chip tiny soft">학교 안</span>'}
      </p>
      <p class="bc-sub2">${book.subject ? esc(book.subject) + ' · ' : ''}${book.target ? esc(book.target) + ' · ' : ''}${since(book.updated_at)} 고침${book.owner_name ? ` · ${esc(book.owner_name)}` : ''}</p>
      <div class="bc-actions">
        <button type="button" class="btn small primary" data-open="${book.id}">${me ? '열기' : '읽기'}</button>
        ${me ? `<button type="button" class="btn small ghost" data-edit="${book.id}">설정</button>` : ''}
      </div>
    </div>
  </article>`;
}

export async function renderShelf(host, ctx) {
  const { me, go, openDemo } = ctx;
  host.innerHTML = `
  <section class="shelf">
    <div class="hero">
      <div class="hero-copy">
        <span class="eyebrow">별무리교육연구소 · 교재 제작</span>
        <h1>수업 메모에서<br>교재 한 권까지</h1>
        <p class="hero-sub">단원 원고를 쓰고, AI 초안을 다듬고, 판형에 맞춰 조판해 바로 인쇄합니다. 교사들이 함께 쓰고 검토 메모로 고칩니다.</p>
        <div class="hero-actions">
          ${me ? `
            <button type="button" class="btn primary big" data-act="new">＋ 새 교재 만들기</button>
            <button type="button" class="btn big" data-act="sample">샘플 교재 만들기</button>`
          : `<button type="button" class="btn primary big" data-act="login">구글로 로그인</button>
             <button type="button" class="btn big" data-act="demo">샘플로 먼저 둘러보기</button>`}
        </div>
        <p class="hero-note">${me ? `${esc(me.email || '')} 로 로그인됨` : '교재를 만들고 함께 편집하려면 로그인이 필요합니다. 샘플은 로그인 없이 인쇄까지 볼 수 있습니다.'}</p>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="ha-sheet a"><span class="ha-line w80"></span><span class="ha-line w60"></span><span class="ha-box"></span><span class="ha-line w70"></span></div>
        <div class="ha-sheet b"><span class="ha-line w70"></span><span class="ha-line w90"></span><span class="ha-line w50"></span><span class="ha-tag">개념</span></div>
        <div class="ha-sheet c"><span class="ha-line w60"></span><span class="ha-line w80"></span><span class="ha-line w40"></span></div>
      </div>
    </div>

    <div class="steps">
      <div class="step"><span class="step-no">1</span><b>단원 원고</b><p>도입 질문·개념·활동지·교사 팁 뼈대에 맞춰 씁니다. 상자 문법은 버튼 한 번.</p></div>
      <div class="step"><span class="step-no">2</span><b>함께 검토</b><p>교사들이 같은 책을 열고 단원별 검토 메모를 남겨 해결 표시합니다.</p></div>
      <div class="step"><span class="step-no">3</span><b>조판·인쇄</b><p>A4·B5·신국판에 맞춰 표지·목차·쪽번호까지 잡아 PDF로 저장합니다.</p></div>
    </div>

    <div class="shelf-head">
      <h2>교재 책장</h2>
      <div class="shelf-tools">
        <span id="shelf-stats" class="shelf-stats"></span>
        ${me ? '<button type="button" class="btn small" data-act="new">＋ 새 교재</button>' : ''}
      </div>
    </div>
    <div id="book-list" class="book-list"><div class="loading">교재 목록을 불러오는 중…</div></div>
  </section>`;

  const listEl = host.querySelector('#book-list');
  const statsEl = host.querySelector('#shelf-stats');

  let books = [];
  try {
    books = await listBooks();
  } catch (err) {
    listEl.innerHTML = `<div class="empty"><b>교재 목록을 불러오지 못했습니다</b><p>${esc(err.message)}</p><button type="button" class="btn" data-act="retry">다시 시도</button></div>`;
  }

  const stats = me ? await chapterStats() : new Map();
  let totalChapters = 0;
  for (const v of stats.values()) totalChapters += v.total;
  statsEl.textContent = books.length ? `교재 ${books.length}권 · 단원 ${books.length ? totalChapters : 0}개` : '';

  if (books.length) {
    listEl.innerHTML = books.map((b) => bookCard(b, stats.get(b.id), me)).join('');
  } else if (me) {
    listEl.innerHTML = `
      <div class="empty wide">
        <b>아직 교재가 없습니다</b>
        <p>빈 책에서 시작하거나, 3단원짜리 샘플 교재로 조판과 인쇄를 먼저 확인해 보세요.</p>
        <div class="empty-actions">
          <button type="button" class="btn primary" data-act="new">새 교재 만들기</button>
          <button type="button" class="btn" data-act="sample">샘플 교재 만들기</button>
        </div>
      </div>`;
  } else {
    listEl.innerHTML = `
      <div class="empty wide">
        <b>로그인하면 우리 학교 교재가 여기에 모입니다</b>
        <p>로그인 없이도 샘플 교재를 열어 조판·인쇄를 그대로 볼 수 있습니다.</p>
        <div class="empty-actions">
          <button type="button" class="btn primary" data-act="login">구글로 로그인</button>
          <button type="button" class="btn" data-act="demo">샘플로 먼저 둘러보기</button>
        </div>
      </div>`;
  }

  host.querySelector('.shelf').addEventListener('click', async (e) => {
    const open = e.target.closest('[data-open]');
    const edit = e.target.closest('[data-edit]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (open) { go(Number(open.dataset.open)); return; }
    if (edit) {
      const book = books.find((b) => b.id === Number(edit.dataset.edit));
      if (book) {
        bookFormModal({
          book, me,
          onSaved: () => renderShelf(host, ctx),
          onDeleted: () => { location.hash = '#/'; renderShelf(host, ctx); },
        });
      }
      return;
    }
    if (act === 'new') {
      if (!me) { loginWithGoogle(); return; }
      bookFormModal({ me, onSaved: (b) => go(b.id) });
    } else if (act === 'sample') {
      if (!me) { loginWithGoogle(); return; }
      sampleFlow(me, (b) => go(b.id));
    } else if (act === 'login') {
      loginWithGoogle();
    } else if (act === 'demo') {
      openDemo();
    } else if (act === 'retry') {
      renderShelf(host, ctx);
    }
  });
}
