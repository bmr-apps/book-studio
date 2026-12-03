-- 별무리 교재 스튜디오 — 핵심 표(책·단원·검토 메모)와 RLS
-- · 모든 객체는 book_studio 스키마 안에만 만든다.
-- · 정책·함수에서는 auth.uid() 대신 bmr.uid() 를 쓴다(개발자 DB 계정은 auth 스키마 권한이 없음).
-- · 이 앱의 규칙: **로그인한 교사는 서로의 책을 함께 열람·편집한다**(학교 안 공동 집필 공간).
--   공개(is_public)로 표시한 책만 로그인하지 않은 사람도 읽을 수 있다(홈페이지에 올릴 교재 미리보기용).
-- · 원고는 지우지 않고 남긴다 — 단원 삭제는 정말 지우되, 검토 메모는 단원과 함께만 사라진다.

-- book_studio 스키마는 BMR APPS 허브가 이 앱 몫으로 이미 만들어 두었다.
-- (개발자 계정에는 DB 의 CREATE SCHEMA 권한이 없어 create schema 는 쓰지 않는다)

-- ---------------------------------------------------------------- 갱신 시각 도우미
create or replace function book_studio.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- 책(교재 프로젝트)
create table if not exists book_studio.books (
  id          bigint generated always as identity primary key,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  subtitle    text check (subtitle is null or char_length(subtitle) <= 200),
  author      text not null default '별무리교육연구소' check (char_length(btrim(author)) between 1 and 80),
  subject     text check (subject is null or char_length(subject) <= 60),      -- 과목·영역
  target      text check (target is null or char_length(target) <= 60),       -- 대상(예: 고등부 10학년)
  description text check (description is null or char_length(description) <= 2000),
  format      text not null default 'A4' check (format in ('A4', 'B5', 'SHINGUK')),
  cover_color text not null default 'cyan' check (cover_color in ('cyan', 'yellow', 'green', 'coral', 'purple')),
  is_public   boolean not null default false,
  owner       uuid,
  owner_name  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists books_updated_idx on book_studio.books (updated_at desc);

-- ---------------------------------------------------------------- 단원(차시)
create table if not exists book_studio.chapters (
  id         bigint generated always as identity primary key,
  book_id    bigint not null references book_studio.books(id) on delete cascade,
  sort       integer not null default 0,
  title      text not null default '새 단원' check (char_length(btrim(title)) between 1 and 160),
  summary    text check (summary is null or char_length(summary) <= 600),
  body       text not null default '' check (char_length(body) <= 400000),
  status     text not null default 'draft' check (status in ('draft', 'review', 'done')),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chapters_book_idx on book_studio.chapters (book_id, sort, id);

-- ---------------------------------------------------------------- 검토 메모
create table if not exists book_studio.chapter_comments (
  id          bigint generated always as identity primary key,
  chapter_id  bigint not null references book_studio.chapters(id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 2000),
  resolved    boolean not null default false,
  author_id   uuid,
  author_name text,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);
create index if not exists chapter_comments_chapter_idx on book_studio.chapter_comments (chapter_id, created_at);

-- ---------------------------------------------------------------- 갱신 시각 자동 기록
drop trigger if exists books_touch_updated on book_studio.books;
create trigger books_touch_updated before update on book_studio.books
  for each row execute function book_studio.touch_updated_at();

drop trigger if exists chapters_touch_updated on book_studio.chapters;
create trigger chapters_touch_updated before update on book_studio.chapters
  for each row execute function book_studio.touch_updated_at();

-- ---------------------------------------------------------------- RLS
alter table book_studio.books             enable row level security;
alter table book_studio.chapters          enable row level security;
alter table book_studio.chapter_comments  enable row level security;

-- 책: 로그인한 교사는 모두 읽고, 공개한 책은 손님도 읽는다.
drop policy if exists books_teacher_read on book_studio.books;
create policy books_teacher_read on book_studio.books for select to authenticated using (true);

drop policy if exists books_public_read on book_studio.books;
create policy books_public_read on book_studio.books for select to anon using (is_public);

-- 책: 로그인한 교사는 함께 만들고 고치고 지운다(학교 안 공동 집필).
drop policy if exists books_teacher_write on book_studio.books;
create policy books_teacher_write on book_studio.books for insert to authenticated with check (true);

drop policy if exists books_teacher_update on book_studio.books;
create policy books_teacher_update on book_studio.books for update to authenticated using (true) with check (true);

drop policy if exists books_teacher_delete on book_studio.books;
create policy books_teacher_delete on book_studio.books for delete to authenticated using (true);

-- 단원: 책과 같은 범위(로그인 교사 전체 / 공개 책은 손님도 읽기).
drop policy if exists chapters_teacher_read on book_studio.chapters;
create policy chapters_teacher_read on book_studio.chapters for select to authenticated using (true);

drop policy if exists chapters_public_read on book_studio.chapters;
create policy chapters_public_read on book_studio.chapters for select to anon
  using (exists (
    select 1 from book_studio.books b
    where b.id = book_studio.chapters.book_id and b.is_public
  ));

drop policy if exists chapters_teacher_write on book_studio.chapters;
create policy chapters_teacher_write on book_studio.chapters for insert to authenticated with check (true);

drop policy if exists chapters_teacher_update on book_studio.chapters;
create policy chapters_teacher_update on book_studio.chapters for update to authenticated using (true) with check (true);

drop policy if exists chapters_teacher_delete on book_studio.chapters;
create policy chapters_teacher_delete on book_studio.chapters for delete to authenticated using (true);

-- 검토 메모: 로그인한 교사만(손님에게는 보이지 않는다).
drop policy if exists comments_teacher_read on book_studio.chapter_comments;
create policy comments_teacher_read on book_studio.chapter_comments for select to authenticated using (true);

drop policy if exists comments_teacher_write on book_studio.chapter_comments;
create policy comments_teacher_write on book_studio.chapter_comments for insert to authenticated with check (true);

drop policy if exists comments_teacher_update on book_studio.chapter_comments;
create policy comments_teacher_update on book_studio.chapter_comments for update to authenticated using (true) with check (true);

drop policy if exists comments_teacher_delete on book_studio.chapter_comments;
create policy comments_teacher_delete on book_studio.chapter_comments for delete to authenticated using (true);

-- ---------------------------------------------------------------- 권한
do $$ begin
  execute 'grant usage on schema book_studio to anon, authenticated';
exception when others then null; end $$;

-- 기본은 읽기만 준다. 손님은 공개 책 범위만 RLS 가 걸러 준다.
grant select on book_studio.books, book_studio.chapters to anon;

-- 로그인한 교사는 쓰기까지 (RLS 정책이 범위를 정한다).
grant select, insert, update, delete
  on book_studio.books, book_studio.chapters, book_studio.chapter_comments
  to authenticated;

-- identity(자동 번호) 열에 값을 넣으려면 시퀀스 사용 권한이 필요하다.
do $$ begin
  execute 'grant usage, select on all sequences in schema book_studio to authenticated';
exception when others then null; end $$;
