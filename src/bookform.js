// 책 만들기·고치기 양식 (책장과 스튜디오가 함께 쓴다)
import { openModal, esc, confirmBox, toast, FORMAT_LABEL, COLOR_LABEL } from './ui.js';
import { createBook, updateBook, deleteBook, createChapter, CHAPTER_TEMPLATE } from './books.js';
import { SAMPLE_BOOK, SAMPLE_CHAPTERS } from './sample.js';

const FORMAT_DESC = {
  A4: '워크북·수업 교재. 활동지와 표를 넣기 좋은 큰 판형',
  B5: '단행본. 손에 들고 읽는 교재·연구 자료',
  SHINGUK: '신국판 152×225mm. 일반 단행본과 같은 크기',
};

export function bookFormModal({ book = null, me, onSaved = null, onDeleted = null }) {
  const isNew = !book;
  const b = book || { title: '', subtitle: '', author: '별무리교육연구소', subject: '', target: '', description: '', format: 'A4', cover_color: 'cyan', is_public: false };
  const colorSwatches = Object.keys(COLOR_LABEL).map((c) => `
    <label class="pick color-pick sw-${c}"><input type="radio" name="cover_color" value="${c}" ${b.cover_color === c ? 'checked' : ''}><span class="sw"></span><span class="pick-label">${COLOR_LABEL[c]}</span></label>`).join('');
  const fmtCards = Object.keys(FORMAT_LABEL).map((f) => `
    <label class="pick fmt-pick"><input type="radio" name="format" value="${f}" ${b.format === f ? 'checked' : ''}>
      <span class="pick-main">${FORMAT_LABEL[f]}</span><span class="pick-sub">${FORMAT_DESC[f]}</span></label>`).join('');

  const body = `
    <form id="book-form" class="form">
      <div class="grid2">
        <div class="field span2"><label for="bf-title">제목 <b class="req">*</b></label>
          <input id="bf-title" name="title" maxlength="120" required value="${esc(b.title)}" placeholder="예: 마을을 읽는 수업"></div>
        <div class="field span2"><label for="bf-sub">부제</label>
          <input id="bf-sub" name="subtitle" maxlength="200" value="${esc(b.subtitle || '')}" placeholder="한 줄로 이 교재를 소개한다면"></div>
        <div class="field"><label for="bf-author">저자·연구소</label>
          <input id="bf-author" name="author" maxlength="80" value="${esc(b.author || '별무리교육연구소')}"></div>
        <div class="field"><label for="bf-subject">과목·영역</label>
          <input id="bf-subject" name="subject" maxlength="60" value="${esc(b.subject || '')}" placeholder="예: 환경·사회"></div>
        <div class="field span2"><label for="bf-target">대상</label>
          <input id="bf-target" name="target" maxlength="60" value="${esc(b.target || '')}" placeholder="예: 고등부 10학년"></div>
      </div>

      <fieldset class="field"><legend>판형</legend><div class="picks fmt-picks">${fmtCards}</div></fieldset>
      <fieldset class="field"><legend>표지 색</legend><div class="picks color-picks">${colorSwatches}</div></fieldset>

      <div class="field"><label for="bf-desc">설명 <span class="hint">(목차·표지 다음에 참고용으로만 저장됩니다)</span></label>
        <textarea id="bf-desc" name="description" rows="3" maxlength="2000" placeholder="이 교재로 무엇을 배우는지 적어 두세요.">${esc(b.description || '')}</textarea></div>

      <label class="check"><input type="checkbox" id="bf-public" ${b.is_public ? 'checked' : ''}>
        <span><b>공개</b> — 로그인하지 않은 사람도 이 책을 읽을 수 있게 합니다. (검토 메모는 보이지 않습니다)</span></label>

      ${isNew ? `<label class="check"><input type="checkbox" id="bf-template" checked>
        <span><b>기본 뼈대 단원 1개 넣기</b> — 도입 질문 → 핵심 개념 → 활동지 → 교사 팁 순서의 빈 단원</span></label>` : ''}

      <div class="modal-actions">
        ${isNew ? '' : '<button type="button" class="btn danger" id="bf-delete">책 지우기</button>'}
        <button type="button" class="btn" data-act="close">취소</button>
        <button type="submit" class="btn primary">${isNew ? '책 만들기' : '저장'}</button>
      </div>
    </form>`;

  const m = openModal({ title: isNew ? '새 교재 만들기' : '책 설정', body, wide: true });
  const form = m.body.querySelector('#book-form');
  const submitBtn = form.querySelector('button[type="submit"]');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const input = {
      title: String(fd.get('title') || '').trim(),
      subtitle: String(fd.get('subtitle') || '').trim(),
      author: String(fd.get('author') || '').trim() || '별무리교육연구소',
      subject: String(fd.get('subject') || '').trim(),
      target: String(fd.get('target') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      format: String(fd.get('format') || 'A4'),
      cover_color: String(fd.get('cover_color') || 'cyan'),
      is_public: form.querySelector('#bf-public')?.checked ?? false,
    };
    if (!input.title) { toast('제목을 적어 주세요.', 'bad'); return; }
    submitBtn.disabled = true;
    submitBtn.textContent = '저장 중…';
    try {
      if (isNew) {
        const created = await createBook({ ...input, owner: me?.id ?? null, owner_name: me?.email ? me.email.split('@')[0] : null });
        if (form.querySelector('#bf-template')?.checked) {
          await createChapter(created.id, { title: '1단원 · 새 단원', body: CHAPTER_TEMPLATE, sort: 10 });
        }
        m.close();
        toast('교재를 만들었습니다.');
        onSaved?.(created);
      } else {
        const saved = await updateBook(book.id, input);
        m.close();
        toast('책 정보를 저장했습니다.');
        onSaved?.(saved);
      }
    } catch (err) {
      toast(err.message, 'bad');
      submitBtn.disabled = false;
      submitBtn.textContent = isNew ? '책 만들기' : '저장';
    }
  });

  form.querySelector('#bf-delete')?.addEventListener('click', async () => {
    const ok = await confirmBox(`「${book.title}」 책과 그 안의 단원·검토 메모를 모두 지웁니다. 되돌릴 수 없습니다.`, { okText: '지우기', danger: true });
    if (!ok) return;
    try {
      await deleteBook(book.id);
      m.close();
      toast('책을 지웠습니다.');
      onDeleted?.(book);
    } catch (err) {
      toast(err.message, 'bad');
    }
  });

  return m;
}

/** 샘플 교재 만들기 — 책 1권 + 3단원 */
export async function createSampleBook(me) {
  const book = await createBook({
    ...SAMPLE_BOOK,
    owner: me?.id ?? null,
    owner_name: me?.email ? me.email.split('@')[0] : null,
  });
  let sort = 10;
  for (const ch of SAMPLE_CHAPTERS) {
    await createChapter(book.id, { title: ch.title, summary: ch.summary, body: ch.body, status: ch.status, sort });
    sort += 10;
  }
  return book;
}

/** 샘플 교재를 DB에 넣기 (버튼에서 바로 부를 때) */
export async function sampleFlow(me, onDone) {
  try {
    toast('샘플 교재를 만드는 중…');
    const book = await createSampleBook(me);
    toast('샘플 교재 3단원을 만들었습니다.');
    onDone?.(book);
  } catch (err) {
    toast(err.message, 'bad');
  }
}
