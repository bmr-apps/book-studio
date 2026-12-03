// 스튜디오 — 목차 / 원고 편집 / 실시간 조판 미리보기 / 검토 메모 / AI 초안 / 인쇄·내보내기
import { getBook, listChapters, listComments, addComment, setCommentResolved, deleteComment, createChapter, updateChapter, deleteChapter, moveChapter, commentCounts } from './books.js';
import { bookFormModal, createSampleBook } from './bookform.js';
import { renderPreview, printBook } from './paginate.js';
import { aiDraft, aiStatus } from './api.js';
import { loginWithGoogle } from './auth.js';
import { esc, toast, since, openModal, confirmBox, download, safeName, textLength, FORMAT_LABEL, FORMAT_SHORT, STATUS_LABEL } from './ui.js';
import { SAMPLE_BOOK, SAMPLE_CHAPTERS } from './sample.js';

const AUTO_SAVE_MS = 900;
const PV_MS = 700;

const TB = {
  h2: ['## ', '\n', '소제목'],
  bold: ['**', '**', '굵게'],
  italic: ['*', '*', '기울임'],
  quote: ['\n> ', '\n', '인용하는 말'],
  ul: ['\n- ', '\n- ', '항목'],
  ol: ['\n1. ', '\n2. ', '항목'],
  table: ['\n| 항목 | 내용 |\n|---|---|\n| ', ' |  |\n', '값'],
  hr: ['\n---\n', '', ''],
  concept: ['\n:::개념 개념 이름\n', '\n:::\n', '학생이 꼭 기억할 한 가지'],
  activity: ['\n:::활동지 활동 이름\n- 활동 목표:\n- 준비물:\n- 순서: 1) … 2) … 3) …\n- 적어 보기: ', '\n:::\n', ''],
  tip: ['\n:::팁\n', '\n:::\n', '수업 운영 팁: 시간 배분, 흔한 오해, 준비물'],
  question: ['\n:::질문\n', '\n:::\n', '수업을 여는 질문'],
};

function hhmm(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const unitOf = (status) => `<span class="st-dot st-${esc(status)}"></span>${STATUS_LABEL[status] || '초안'}`;

/** 책 한 권 열기 (DB) */
export async function openStudio(host, { bookId, me, ctx }) {
  host.innerHTML = '<div class="loading">교재를 여는 중…</div>';
  let book;
  let chapters;
  try {
    book = await getBook(bookId);
    if (!book) throw new Error('책을 찾을 수 없습니다. 삭제되었거나 볼 권한이 없습니다.');
    chapters = await listChapters(book.id);
  } catch (err) {
    host.innerHTML = `<div class="empty"><b>교재를 열지 못했습니다</b><p>${esc(err.message)}</p><button class="btn" id="back-shelf">책장으로</button></div>`;
    host.querySelector('#back-shelf')?.addEventListener('click', () => ctx.go());
    return () => {};
  }
  return mount(host, { book, chapters, me, readOnly: !me, ctx, demo: false });
}

/** 샘플 교재 둘러보기 (DB를 건드리지 않는 체험용) */
export function openDemo(host, { me, ctx }) {
  const book = { ...SAMPLE_BOOK, id: 'demo', owner_name: '별무리교육연구소' };
  const chapters = SAMPLE_CHAPTERS.map((c, i) => ({ ...c, id: `demo-${i + 1}`, book_id: 'demo', sort: (i + 1) * 10, body: c.body }));
  return mount(host, { book, chapters, me, readOnly: true, ctx, demo: true });
}

function mount(host, opts) {
  const { book, chapters, me, readOnly, ctx, demo } = opts;
  let state = {
    book,
    chapters: chapters.map((c) => ({ ...c })),
    currentId: chapters[0]?.id ?? null,
    comments: [],
    counts: new Map(),
    dirty: false,
    user: me,
    readOnly,
    pvTab: 'book',
    saveTimer: null,
    pvTimer: null,
  };

  host.innerHTML = `
  <section class="studio${readOnly ? ' readonly' : ''}${demo ? ' demo' : ''}">
    ${demo ? `<div class="demo-bar"><b>샘플 교재를 보고 있습니다.</b> 조판·인쇄를 그대로 확인해 보세요.
      ${me ? '<button type="button" class="btn small primary" data-act="make-sample">이 샘플로 내 교재 만들기</button>'
           : '<button type="button" class="btn small primary" data-act="login">로그인하고 내 교재 만들기</button>'}</div>` : ''}
    <div class="studio-bar">
      <button type="button" class="btn small ghost back" data-act="shelf">← 책장</button>
      <div class="sb-book">
        <span class="sb-chip cv-${esc(book.cover_color || 'cyan')}" aria-hidden="true"></span>
        <div class="sb-title">
          <b>${esc(book.title)}</b>
          <span>${esc([book.subtitle, book.subject].filter(Boolean).join(' · '))}</span>
        </div>
      </div>
      <div class="sb-tags">
        <span class="chip tiny" id="sb-format">${FORMAT_SHORT[book.format] || 'A4'}</span>
        <span class="chip tiny soft" id="sb-chapters">단원 ${state.chapters.length}</span>
        ${book.is_public ? '<span class="chip tiny yellow">공개</span>' : '<span class="chip tiny soft">학교 안</span>'}
        ${readOnly ? '<span class="chip tiny coral">읽기 전용</span>' : ''}
      </div>
      <div class="sb-actions">
        ${readOnly ? '' : '<button type="button" class="btn small" data-act="ai">✨ AI 도우미</button>'}
        <button type="button" class="btn small primary" data-act="print">🖨 인쇄용 PDF 저장</button>
        <button type="button" class="btn small" data-act="export">⬇ 마크다운</button>
        ${readOnly ? '' : '<button type="button" class="btn small ghost" data-act="settings">⚙ 설정</button>'}
      </div>
    </div>

    <div class="studio-grid">
      <aside class="pane toc-pane">
        <div class="pane-head"><h2>목차</h2><span class="pane-sub" id="toc-count"></span>
          ${readOnly ? '' : '<button type="button" class="btn tiny" data-act="add">＋ 단원</button>'}</div>
        <ol class="toc-list" id="toc-list"></ol>
        ${readOnly ? '<p class="pane-note">읽기 전용입니다. 로그인하면 함께 편집할 수 있습니다.</p>'
          : '<p class="pane-note">▲▼로 순서를 바꾸고, 단원을 눌러 원고를 씁니다.</p>'}
      </aside>

      <section class="pane editor-pane">
        <div class="ed-head">
          <input id="ch-title" class="ed-title" maxlength="160" placeholder="단원 제목" aria-label="단원 제목">
          <select id="ch-status" class="ed-status" aria-label="단원 상태">
            <option value="draft">초안</option><option value="review">검토 중</option><option value="done">완료</option>
          </select>
          <span class="ed-save" id="save-state">${readOnly ? '읽기 전용' : '저장됨'}</span>
        </div>
        <div class="toolbar" id="toolbar" role="toolbar" aria-label="원고 도구">
          <button type="button" data-ins="h2" title="소제목">H</button>
          <button type="button" data-ins="bold" title="굵게"><b>B</b></button>
          <button type="button" data-ins="italic" title="기울임"><i>I</i></button>
          <span class="tb-sep"></span>
          <button type="button" data-ins="ul" title="목록">• 목록</button>
          <button type="button" data-ins="ol" title="번호 목록">1. 목록</button>
          <button type="button" data-ins="table" title="표">▦ 표</button>
          <button type="button" data-ins="quote" title="인용">❝ 인용</button>
          <button type="button" data-ins="hr" title="구분선">―</button>
          <span class="tb-sep"></span>
          <button type="button" class="tb-box tb-concept" data-ins="concept">＋ 개념</button>
          <button type="button" class="tb-box tb-activity" data-ins="activity">＋ 활동지</button>
          <button type="button" class="tb-box tb-tip" data-ins="tip">＋ 교사 팁</button>
          <button type="button" class="tb-box tb-question" data-ins="question">＋ 도입 질문</button>
        </div>
        <textarea id="ch-body" class="ed-body" spellcheck="false" aria-label="원고"></textarea>
        <div class="ed-foot"><span id="ed-count">0자</span><span class="ed-hint">마크다운 · 상자는 :::개념 / :::활동지 / :::팁 / :::질문</span></div>
      </section>

      <aside class="pane preview-pane">
        <div class="pv-head">
          <div class="pv-tabs">
            <button type="button" data-pv="book" aria-selected="true">조판 미리보기</button>
            ${readOnly ? '' : '<button type="button" data-pv="notes">검토 메모 <b id="notes-count"></b></button>'}
          </div>
          <span class="pv-meta" id="pv-meta"></span>
        </div>
        <div class="pv-scroll" id="pv-scroll"><div id="pv-book" class="pv-book"></div></div>
        <div class="pv-notes" id="pv-notes" hidden></div>
      </aside>
    </div>
  </section>`;

  const $ = (sel) => host.querySelector(sel);
  const root = host.querySelector('.studio');
  const titleEl = $('#ch-title');
  const statusEl = $('#ch-status');
  const bodyEl = $('#ch-body');
  const saveEl = $('#save-state');
  const pvBook = $('#pv-book');
  const pvNotes = $('#pv-notes');

  const current = () => state.chapters.find((c) => c.id === state.currentId) || null;
  const setSave = (text, kind = '') => { saveEl.textContent = text; saveEl.className = `ed-save ${kind}`; };

  // ---------------------------------------------------------------- 목차
  function renderToc() {
    const ol = $('#toc-list');
    ol.innerHTML = state.chapters.map((c, i) => {
      const cmt = state.counts.get(c.id);
      return `<li class="toc-item${c.id === state.currentId ? ' on' : ''}">
        <button type="button" class="toc-open" data-open="${c.id}">
          <span class="toc-num">${String(i + 1).padStart(2, '0')}</span>
          <span class="toc-name">${esc(c.title || '제목 없는 단원')}</span>
          <span class="toc-sub">${unitOf(c.status)}${cmt?.open ? ` · 메모 ${cmt.open}` : ''}</span>
        </button>
        ${state.readOnly ? '' : `<span class="toc-tools">
          <button type="button" class="mini" data-mv="up" data-i="${i}" title="위로" aria-label="위로" ${i === 0 ? 'disabled' : ''}>▲</button>
          <button type="button" class="mini" data-mv="down" data-i="${i}" title="아래로" aria-label="아래로" ${i === state.chapters.length - 1 ? 'disabled' : ''}>▼</button>
          <button type="button" class="mini del" data-del="${c.id}" title="단원 지우기" aria-label="단원 지우기">✕</button>
        </span>`}
      </li>`;
    }).join('') || '<li class="toc-empty">단원이 없습니다. ＋ 단원으로 시작하세요.</li>';
    $('#toc-count').textContent = `${state.chapters.length}개`;
    const sb = $('#sb-chapters');
    if (sb) sb.textContent = `단원 ${state.chapters.length}`;
  }

  function updateTocName() {
    const c = current();
    if (!c) return;
    const row = $(`#toc-list .toc-item.on`);
    if (!row) return;
    const name = row.querySelector('.toc-name');
    if (name) name.textContent = c.title || '제목 없는 단원';
    const sub = row.querySelector('.toc-sub');
    if (sub) {
      const cmt = state.counts.get(c.id);
      sub.innerHTML = `${unitOf(c.status)}${cmt?.open ? ` · 메모 ${cmt.open}` : ''}`;
    }
  }

  function updateCount() {
    const n = textLength(bodyEl.value);
    $('#ed-count').textContent = `${n.toLocaleString('ko-KR')}자 (공백 제외)`;
  }

  // ---------------------------------------------------------------- 미리보기
  function drawPreview() {
    if (state.pvTab !== 'book') return;
    try {
      const total = renderPreview(pvBook, state.book, state.chapters);
      $('#pv-meta').textContent = `${total}쪽 · ${FORMAT_SHORT[state.book.format] || 'A4'}`;
    } catch (err) {
      pvBook.innerHTML = `<p class="pv-error">미리보기를 그리지 못했습니다: ${esc(err.message)}</p>`;
    }
  }

  function schedulePreview() {
    clearTimeout(state.pvTimer);
    state.pvTimer = setTimeout(drawPreview, PV_MS);
  }

  // ---------------------------------------------------------------- 검토 메모
  async function loadNotes() {
    if (state.readOnly || demo) return;
    const c = current();
    if (!c) { state.comments = []; renderNotes(); return; }
    try { state.comments = await listComments(c.id); } catch { state.comments = []; }
    renderNotes();
  }

  function renderNotes() {
    if (state.readOnly || demo) return;
    const open = state.comments.filter((x) => !x.resolved).length;
    $('#notes-count').textContent = open ? String(open) : '';
    const cmt = state.counts.get(state.currentId);
    if (cmt) { cmt.open = open; cmt.total = state.comments.length; }
    pvNotes.innerHTML = `
      <form id="cmt-form" class="cmt-form">
        <label for="cmt-body" class="sr-only">검토 메모</label>
        <textarea id="cmt-body" rows="3" maxlength="2000" placeholder="이 단원에서 고칠 점·확인할 점을 남겨 주세요. (예: 활동 2 준비물에 자 없음)"></textarea>
        <button type="submit" class="btn small primary">메모 남기기</button>
      </form>
      <ul class="cmt-list">
        ${state.comments.length ? state.comments.map((x) => `
          <li class="cmt${x.resolved ? ' done' : ''}" data-cmt="${x.id}">
            <div class="cmt-top">
              <b>${esc(x.author_name || '교사')}</b>
              <span>${since(x.created_at)}</span>
              <span class="cmt-state">${x.resolved ? '해결됨' : '열림'}</span>
            </div>
            <p class="cmt-body">${esc(x.body).replace(/\n/g, '<br>')}</p>
            <div class="cmt-acts">
              <button type="button" class="btn tiny" data-cmt-toggle="${x.id}" data-res="${x.resolved ? '0' : '1'}">${x.resolved ? '되돌리기' : '해결 표시'}</button>
              <button type="button" class="btn tiny ghost" data-cmt-del="${x.id}">지우기</button>
            </div>
          </li>`).join('') : '<li class="cmt-empty">아직 검토 메모가 없습니다.</li>'}
      </ul>`;
  }

  // ---------------------------------------------------------------- 저장
  function onEdit() {
    const c = current();
    if (!c || state.readOnly) return;
    c.title = titleEl.value.trim() || '제목 없는 단원';
    c.status = statusEl.value;
    c.body = bodyEl.value;
    state.dirty = true;
    setSave('저장 대기');
    updateTocName();
    updateCount();
    schedulePreview();
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveNow, AUTO_SAVE_MS);
  }

  async function saveNow() {
    if (state.readOnly || demo) return;
    const c = current();
    if (!c || !state.dirty) return;
    state.dirty = false;
    setSave('저장 중…');
    try {
      const saved = await updateChapter(c.id, {
        title: c.title,
        body: c.body,
        status: c.status,
        updated_by: state.user?.id ?? null,
      });
      c.updated_at = saved.updated_at;
      state.book.updated_at = saved.updated_at;
      setSave(`저장됨 ${hhmm()}`);
      if (state.dirty) { setSave('저장 대기'); clearTimeout(state.saveTimer); state.saveTimer = setTimeout(saveNow, AUTO_SAVE_MS); }
    } catch (err) {
      state.dirty = true;
      setSave('저장 실패', 'bad');
      toast(err.message, 'bad');
    }
  }

  async function flushSave() {
    clearTimeout(state.saveTimer);
    if (state.dirty) await saveNow();
  }

  // ---------------------------------------------------------------- 단원 열기
  async function selectChapter(id) {
    if (id === state.currentId) return;
    await flushSave();
    state.currentId = id;
    loadChapter();
  }

  function loadChapter() {
    const c = current();
    if (!c) {
      titleEl.value = '';
      bodyEl.value = '';
      statusEl.value = 'draft';
      renderToc();
      return;
    }
    titleEl.value = c.title || '';
    statusEl.value = c.status || 'draft';
    bodyEl.value = c.body || '';
    titleEl.disabled = state.readOnly;
    statusEl.disabled = state.readOnly;
    bodyEl.readOnly = state.readOnly;
    host.querySelector('#toolbar').classList.toggle('off', state.readOnly);
    updateCount();
    renderToc();
    setSave(state.readOnly ? '읽기 전용' : `저장됨 ${c.updated_at ? hhmm(new Date(c.updated_at)) : ''}`);
    schedulePreview();
    loadNotes();
  }

  // ---------------------------------------------------------------- 도구 모음
  function insertSnippet(kind) {
    if (state.readOnly) return;
    const [pre, post, placeholder] = TB[kind] || TB.h2;
    const s = bodyEl.selectionStart;
    const e = bodyEl.selectionEnd;
    const hadSel = e > s;
    const sel = hadSel ? bodyEl.value.slice(s, e) : placeholder;
    bodyEl.setRangeText(pre + sel + post, s, e, 'end');
    const caret = s + pre.length;
    bodyEl.focus();
    bodyEl.setSelectionRange(caret, caret + sel.length);
    onEdit();
  }

  // ---------------------------------------------------------------- AI 초안
  async function openAi() {
    if (state.readOnly) return;
    const c = current();
    const st = await aiStatus();
    const ready = st ? st.ai_hub !== false : null;
    const body = `
      <div class="ai-form">
        <div class="ai-status ${ready === false ? 'bad' : ready ? 'ok' : 'warn'}">
          ${ready === false ? '⚠️ AI 토큰이 아직 준비되지 않았습니다 — 허브 개발자 셀프서비스에서 확인이 필요합니다.'
            : ready ? '허브 AI 연결됨 · 생성한 원고는 교사가 고쳐 쓰는 초안입니다.'
            : 'AI 연결 상태를 확인하지 못했습니다. 그래도 시도해 볼 수 있습니다.'}
        </div>
        <div class="field"><span class="label">무엇을 할까요?</span>
          <div class="picks seg">
            <label class="pick"><input type="radio" name="aimode" value="draft" checked><span>새 단원 초안</span></label>
            <label class="pick"><input type="radio" name="aimode" value="polish"><span>이 원고 다듬기</span></label>
          </div>
        </div>
        <div class="field"><label for="ai-topic">주제·차시</label>
          <input id="ai-topic" maxlength="300" value="${esc(c?.title || '')}" placeholder="예: 물길을 따라 마을을 걷다"></div>
        <div class="field"><label for="ai-notes">수업 메모·자료 <span class="hint">(있으면 초안이 훨씬 구체적입니다)</span></label>
          <textarea id="ai-notes" rows="6" maxlength="12000" placeholder="이번 차시에서 다룰 내용, 학생 수준, 준비물, 지난 시간에 한 것…"></textarea></div>
        <p class="ai-context">과목 ${esc(state.book.subject || '-')} · 대상 ${esc(state.book.target || '-')} · 판형 ${FORMAT_SHORT[state.book.format]}</p>
        <div class="modal-actions">
          <button type="button" class="btn" data-act="close">닫기</button>
          <button type="button" class="btn primary" id="ai-run">초안 만들기</button>
        </div>
        <div id="ai-out" hidden>
          <div class="ai-out-head"><b>AI 결과</b><span id="ai-model" class="hint"></span></div>
          <textarea id="ai-text" rows="18" spellcheck="false"></textarea>
          <div class="modal-actions">
            <button type="button" class="btn" id="ai-copy">복사</button>
            <button type="button" class="btn" id="ai-overwrite">이 단원에 덮어쓰기</button>
            <button type="button" class="btn primary" id="ai-new">새 단원으로 추가</button>
          </div>
        </div>
      </div>`;
    const m = openModal({ title: 'AI 초안 도우미', body, wide: true });
    const runBtn = m.body.querySelector('#ai-run');
    const out = m.body.querySelector('#ai-out');
    const textEl = m.body.querySelector('#ai-text');

    runBtn.addEventListener('click', async () => {
      const mode = m.body.querySelector('input[name="aimode"]:checked')?.value === 'polish' ? 'polish' : 'draft';
      const topic = m.body.querySelector('#ai-topic').value.trim();
      const notes = m.body.querySelector('#ai-notes').value.trim();
      if (mode === 'draft' && topic.length < 2) { toast('주제를 조금 더 적어 주세요.', 'bad'); return; }
      if (mode === 'polish' && textLength(bodyEl.value) < 30) { toast('다듬을 원고가 너무 짧습니다.', 'bad'); return; }
      runBtn.disabled = true;
      runBtn.textContent = 'AI가 쓰는 중… (최대 1분)';
      try {
        const r = await aiDraft({
          mode,
          topic,
          notes,
          title: c?.title || topic,
          subject: state.book.subject || '',
          target: state.book.target || '',
          existing: mode === 'polish' ? bodyEl.value : '',
        });
        textEl.value = r.text || '';
        const modelEl = m.body.querySelector('#ai-model');
        modelEl.textContent = r.model ? `${r.provider} · ${r.model}` : '';
        modelEl.dataset.via = r.via || '';
        out.hidden = false;
        out.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (err) {
        toast(err.message, 'bad');
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = '초안 만들기';
      }
    });

    m.body.querySelector('#ai-copy')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(textEl.value); toast('결과를 복사했습니다.'); }
      catch { textEl.select(); toast('Ctrl+C 로 복사해 주세요.'); }
    });

    m.body.querySelector('#ai-overwrite')?.addEventListener('click', async () => {
      const ok = await confirmBox('지금 이 단원의 원고를 AI 결과로 바꿉니다. (되돌릴 수 없습니다)', { okText: '바꾸기', danger: true });
      if (!ok) return;
      bodyEl.value = textEl.value;
      onEdit();
      m.close();
      toast('AI 결과로 원고를 바꿨습니다. 저장 중…');
    });

    m.body.querySelector('#ai-new')?.addEventListener('click', async () => {
      const t = (m.body.querySelector('#ai-topic').value.trim() || 'AI 초안').slice(0, 160);
      const btn = m.body.querySelector('#ai-new');
      btn.disabled = true;
      try {
        const maxSort = state.chapters.reduce((a, c) => Math.max(a, c.sort || 0), 0);
        const made = await createChapter(state.book.id, { title: t, body: textEl.value, sort: maxSort + 10 });
        state.chapters.push(made);
        m.close();
        state.currentId = made.id;
        loadChapter();
        toast('새 단원으로 추가했습니다.');
      } catch (err) {
        toast(err.message, 'bad');
        btn.disabled = false;
      }
    });
  }

  // ---------------------------------------------------------------- 내보내기
  function toMarkdown() {
    const b = state.book;
    const L = [`# ${b.title}`];
    if (b.subtitle) L.push('', `> ${b.subtitle}`);
    L.push('', `- 저자: ${b.author}`, `- 판형: ${FORMAT_LABEL[b.format] || b.format}`);
    if (b.subject) L.push(`- 과목·영역: ${b.subject}`);
    if (b.target) L.push(`- 대상: ${b.target}`);
    if (b.description) L.push('', b.description);
    L.push('', '## 목차', '');
    state.chapters.forEach((c, i) => L.push(`${i + 1}. ${c.title}`));
    state.chapters.forEach((c, i) => {
      L.push('', '---', '', `# ${i + 1}. ${c.title}`);
      if (c.summary) L.push('', `> ${c.summary}`);
      L.push('', c.body || '');
    });
    return L.join('\n');
  }

  function exportMd() {
    const name = safeName(state.book.title, '교재');
    download(`${name}.md`, toMarkdown(), 'text/markdown;charset=utf-8');
    toast('마크다운 파일을 내려받았습니다.');
  }

  // 화면 동작 (이 화면(root)에만 건다 — 다시 열어도 옛 화면의 동작이 겹치지 않게)
  root.addEventListener('click', async (e) => {
    const open = e.target.closest('[data-open]');
    const mv = e.target.closest('[data-mv]');
    const del = e.target.closest('[data-del]');
    const ins = e.target.closest('[data-ins]');
    const pv = e.target.closest('[data-pv]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    const cmtToggle = e.target.closest('[data-cmt-toggle]');
    const cmtDel = e.target.closest('[data-cmt-del]');

    if (open) { await selectChapter(open.dataset.open.includes('-') ? open.dataset.open : Number(open.dataset.open)); return; }

    if (mv) {
      const i = Number(mv.dataset.i);
      await flushSave();
      try {
        const ok = await moveChapter(state.chapters, i, mv.dataset.mv === 'up' ? -1 : 1);
        if (ok) { renderToc(); schedulePreview(); toast('순서를 바꿨습니다.'); }
      } catch (err) { toast(err.message, 'bad'); }
      return;
    }

    if (del) {
      const id = del.dataset.del.includes('-') ? del.dataset.del : Number(del.dataset.del);
      const c = state.chapters.find((x) => x.id === id);
      if (!c) return;
      const ok = await confirmBox(`「${c.title}」 단원과 검토 메모를 지웁니다. 되돌릴 수 없습니다.`, { okText: '지우기', danger: true });
      if (!ok) return;
      try {
        await deleteChapter(c.id);
        state.counts.delete(c.id);
        state.chapters = state.chapters.filter((x) => x.id !== c.id);
        if (state.currentId === c.id) state.currentId = state.chapters[0]?.id ?? null;
        loadChapter();
        schedulePreview();
        toast('단원을 지웠습니다.');
      } catch (err) { toast(err.message, 'bad'); }
      return;
    }

    if (ins) { insertSnippet(ins.dataset.ins); return; }

    if (pv) {
      state.pvTab = pv.dataset.pv;
      host.querySelectorAll('[data-pv]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.pv === state.pvTab)));
      $('#pv-scroll').hidden = state.pvTab !== 'book';
      pvNotes.hidden = state.pvTab !== 'notes';
      if (state.pvTab === 'book') drawPreview();
      else loadNotes();
      return;
    }

    if (cmtToggle) {
      try {
        await setCommentResolved(Number(cmtToggle.dataset.cmtToggle), cmtToggle.dataset.res === '1', state.user);
        await loadNotes();
      } catch (err) { toast(err.message, 'bad'); }
      return;
    }
    if (cmtDel) {
      const ok = await confirmBox('이 검토 메모를 지웁니다.', { okText: '지우기', danger: true });
      if (!ok) return;
      try { await deleteComment(Number(cmtDel.dataset.cmtDel)); await loadNotes(); }
      catch (err) { toast(err.message, 'bad'); }
      return;
    }

    if (!act) return;
    if (act === 'shelf') { await flushSave(); ctx.go(); }
    else if (act === 'add') {
      await flushSave();
      try {
        const maxSort = state.chapters.reduce((a, c) => Math.max(a, c.sort || 0), 0);
        const made = await createChapter(state.book.id, { title: `${state.chapters.length + 1}단원 · 새 단원`, body: '', sort: maxSort + 10 });
        state.chapters.push(made);
        state.currentId = made.id;
        loadChapter();
        schedulePreview();
        titleEl.focus();
        titleEl.select();
      } catch (err) { toast(err.message, 'bad'); }
    } else if (act === 'print') {
      await flushSave();
      const built = printBook(state.book, state.chapters);
      if (built) toast(`인쇄 창을 엽니다 — ${built.total}쪽 · ${FORMAT_LABEL[state.book.format] || state.book.format}. 용지 크기는 판형에 맞춰져 있습니다.`);
    } else if (act === 'export') {
      await flushSave();
      exportMd();
    } else if (act === 'ai') openAi();
    else if (act === 'settings') {
      await flushSave();
      bookFormModal({
        book: state.book, me: state.user,
        onSaved: (saved) => {
          state.book = { ...state.book, ...saved };
          host.querySelector('.sb-title b').textContent = saved.title;
          const fmtChip = host.querySelector('#sb-format');
          if (fmtChip) fmtChip.textContent = FORMAT_SHORT[saved.format] || saved.format;
          drawPreview();
          toast('책 정보를 저장했습니다.');
        },
        onDeleted: () => ctx.go(),
      });
    } else if (act === 'login') loginWithGoogle();
    else if (act === 'make-sample') {
      try {
        toast('샘플 교재를 만드는 중…');
        const made = await createSampleBook(state.user);
        toast('내 교재로 만들었습니다. 이제 고쳐 쓸 수 있습니다.');
        ctx.go(made.id);
      } catch (err) { toast(err.message, 'bad'); }
    }
  });

  root.addEventListener('submit', async (e) => {
    if (e.target.id !== 'cmt-form') return;
    e.preventDefault();
    const ta = e.target.querySelector('#cmt-body');
    const text = ta.value.trim();
    if (!text) return;
    if (!state.currentId || demo) return;
    try {
      await addComment(state.currentId, text, { ...state.user, email: state.user?.email || '' });
      ta.value = '';
      await loadNotes();
      toast('검토 메모를 남겼습니다.');
    } catch (err) { toast(err.message, 'bad'); }
  });

  titleEl.addEventListener('input', onEdit);
  statusEl.addEventListener('change', onEdit);
  bodyEl.addEventListener('input', onEdit);
  bodyEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); flushSave(); toast('저장했습니다.'); }
    if (e.key === 'Tab') {
      e.preventDefault();
      bodyEl.setRangeText('  ', bodyEl.selectionStart, bodyEl.selectionEnd, 'end');
      onEdit();
    }
  });

  const onHide = () => { if (document.hidden) flushSave(); };
  document.addEventListener('visibilitychange', onHide);
  const onBeforeUnload = (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onBeforeUnload);

  // 검토 메모 숫자(단원별)
  if (!demo && me) commentCounts(state.chapters.map((c) => c.id)).then((m) => { state.counts = m; renderToc(); }).catch(() => {});

  loadChapter();

  return async () => {
    await flushSave();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}
