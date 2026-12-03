// 데이터 — 책·단원·검토 메모 (Supabase, book_studio 스키마)
// RLS: 로그인한 교사는 모두 읽고 쓰며, 공개한 책은 로그인 없이도 읽힌다. 범위는 DB가 정한다.
import { supabase } from './supabase.js';

const BOOK = 'id,title,subtitle,author,subject,target,description,format,cover_color,is_public,owner,owner_name,created_at,updated_at';
const CHAP = 'id,book_id,sort,title,summary,body,status,updated_by,created_at,updated_at';
const CMT = 'id,chapter_id,body,resolved,author_id,author_name,created_at,resolved_at';

function fail(error, what) {
  const msg = error?.message || String(error || '알 수 없는 오류');
  const e = new Error(`${what} 실패: ${msg}`);
  e.cause = error;
  return e;
}

export async function listBooks() {
  const { data, error } = await supabase.from('books').select(BOOK).order('updated_at', { ascending: false }).limit(300);
  if (error) throw fail(error, '책 목록을 불러오지');
  return data ?? [];
}

export async function getBook(id) {
  const { data, error } = await supabase.from('books').select(BOOK).eq('id', id).maybeSingle();
  if (error) throw fail(error, '책을 불러오지');
  return data;
}

export async function createBook(input) {
  const row = {
    title: input.title,
    subtitle: input.subtitle || null,
    author: input.author || '별무리교육연구소',
    subject: input.subject || null,
    target: input.target || null,
    description: input.description || null,
    format: input.format || 'A4',
    cover_color: input.cover_color || 'cyan',
    is_public: Boolean(input.is_public),
    owner: input.owner ?? null,
    owner_name: input.owner_name || null,
  };
  const { data, error } = await supabase.from('books').insert(row).select(BOOK).single();
  if (error) throw fail(error, '책을 만들지');
  return data;
}

export async function updateBook(id, patch) {
  const { data, error } = await supabase.from('books').update(patch).eq('id', id).select(BOOK).single();
  if (error) throw fail(error, '책 정보를 저장하지');
  return data;
}

export async function deleteBook(id) {
  const { error } = await supabase.from('books').delete().eq('id', id);
  if (error) throw fail(error, '책을 지우지');
}

export async function listChapters(bookId) {
  const { data, error } = await supabase.from('chapters').select(CHAP).eq('book_id', bookId).order('sort', { ascending: true }).order('id', { ascending: true });
  if (error) throw fail(error, '단원을 불러오지');
  return data ?? [];
}

export async function chapterStats() {
  const { data, error } = await supabase.from('chapters').select('book_id,status');
  if (error) return new Map();
  const m = new Map();
  for (const r of data ?? []) {
    const s = m.get(r.book_id) || { total: 0, done: 0, review: 0 };
    s.total++;
    if (r.status === 'done') s.done++;
    if (r.status === 'review') s.review++;
    m.set(r.book_id, s);
  }
  return m;
}

export async function createChapter(bookId, { title = '새 단원', body = '', summary = null, sort = null, status = 'draft' } = {}) {
  let s = sort;
  if (s == null) {
    const { data } = await supabase.from('chapters').select('sort').eq('book_id', bookId).order('sort', { ascending: false }).limit(1);
    s = (data?.[0]?.sort ?? 0) + 10;
  }
  const { data, error } = await supabase.from('chapters').insert({ book_id: bookId, title, body, summary, sort: s, status }).select(CHAP).single();
  if (error) throw fail(error, '단원을 만들지');
  return data;
}

export async function updateChapter(id, patch) {
  const { data, error } = await supabase.from('chapters').update(patch).eq('id', id).select(CHAP).single();
  if (error) throw fail(error, '원고를 저장하지');
  return data;
}

export async function deleteChapter(id) {
  const { error } = await supabase.from('chapters').delete().eq('id', id);
  if (error) throw fail(error, '단원을 지우지');
}

/** 단원 순서를 한 칸 위/아래로. 이웃과 sort 값을 맞바꾼다. */
export async function moveChapter(chapters, index, dir) {
  const j = index + dir;
  if (j < 0 || j >= chapters.length) return false;
  const a = chapters[index];
  const b = chapters[j];
  const sa = a.sort;
  const sb = b.sort;
  // sort 가 같을 수 있으므로(예전 데이터) 한 번 정리한다
  if (sa === sb) {
    const { error } = await supabase.from('chapters').update({ sort: sb + dir }).eq('id', b.id);
    if (error) throw fail(error, '단원 순서를 바꾸지');
  } else {
    const { error: e1 } = await supabase.from('chapters').update({ sort: sb }).eq('id', a.id);
    if (e1) throw fail(e1, '단원 순서를 바꾸지');
    const { error: e2 } = await supabase.from('chapters').update({ sort: sa }).eq('id', b.id);
    if (e2) throw fail(e2, '단원 순서를 바꾸지');
  }
  const tmp = chapters[index];
  chapters[index] = chapters[j];
  chapters[j] = tmp;
  // 화면에 들고 있는 값도 같이 맞춰 둔다 — 안 그러면 바로 다음 ▲▼가 예전 값으로 계산해 순서가 되돌아가지 않는다
  if (sa !== sb) { a.sort = sb; b.sort = sa; } else { b.sort = sb + dir; }
  return true;
}

export async function listComments(chapterId) {
  const { data, error } = await supabase.from('chapter_comments').select(CMT).eq('chapter_id', chapterId).order('created_at', { ascending: true });
  if (error) throw fail(error, '검토 메모를 불러오지');
  return data ?? [];
}

export async function commentCounts(chapterIds) {
  const ids = (chapterIds || []).filter((x) => typeof x === 'number');
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('chapter_comments').select('chapter_id,resolved').in('chapter_id', ids);
  if (error) return new Map();
  const m = new Map();
  for (const r of data ?? []) {
    const cur = m.get(r.chapter_id) || { total: 0, open: 0 };
    cur.total++;
    if (!r.resolved) cur.open++;
    m.set(r.chapter_id, cur);
  }
  return m;
}

export async function addComment(chapterId, body, user) {
  const { data, error } = await supabase.from('chapter_comments').insert({
    chapter_id: chapterId,
    body,
    author_id: user?.id ?? null,
    author_name: user?.email ? user.email.split('@')[0] : '교사',
  }).select(CMT).single();
  if (error) throw fail(error, '메모를 남기지');
  return data;
}

export async function setCommentResolved(id, resolved, user) {
  const { data, error } = await supabase.from('chapter_comments').update({
    resolved,
    resolved_at: resolved ? new Date().toISOString() : null,
    resolved_by: resolved ? (user?.id ?? null) : null,
  }).eq('id', id).select(CMT).single();
  if (error) throw fail(error, '메모 상태를 바꾸지');
  return data;
}

export async function deleteComment(id) {
  const { error } = await supabase.from('chapter_comments').delete().eq('id', id);
  if (error) throw fail(error, '메모를 지우지');
}

/** 새 책에 넣을 빈 단원 뼈대 (고정 뼈대: 도입 질문 → 개념 → 활동지 → 교사 팁) */
export const CHAPTER_TEMPLATE = `## 도입 질문

:::질문
이 단원을 열며 학생에게 던질 질문을 적어 보세요.
:::

## 핵심 개념

개념을 설명하는 글을 적으세요. 굵게(**), 기울임(*), 목록(-), 표(|)를 쓸 수 있습니다.

:::개념 개념 이름
학생이 꼭 기억해야 할 한 가지.
:::

## 학생 활동지

:::활동지 활동 이름
- 활동 목표:
- 준비물:
- 순서: 1) … 2) … 3) …
- 적어 보기:
:::

## 교사 팁과 평가

:::팁
수업 운영 팁(시간 배분, 흔한 오해, 준비물)을 적으세요.
:::

- 평가 기준 1:
- 평가 기준 2:
`;
