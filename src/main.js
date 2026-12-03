// 별무리 교재 스튜디오 — 시작 파일. 로그인 상태와 주소(#)에 따라 책장·스튜디오를 그린다.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { applyAppInfo } from './app-info.js';
import { supabase } from './supabase.js';
import { loginWithGoogle, logout, onUserChange } from './auth.js';
import { renderShelf } from './shelf.js';
import { openStudio, openDemo } from './studio.js';
import { toast, esc } from './ui.js';

const app = document.getElementById('app');
let me = null;
let cleanup = null;
let routing = false;
let pendingRoute = false;

const ctx = {
  get me() { return me; },
  go(bookId) {
    const h = bookId == null ? '#/' : `#/book/${bookId}`;
    if (location.hash === h) route();
    else location.hash = h;
  },
  openDemo() {
    if (location.hash === '#/demo') route();
    else location.hash = '#/demo';
  },
};

function renderWho() {
  const label = document.getElementById('who-label');
  const login = document.getElementById('login-btn');
  const out = document.getElementById('logout-btn');
  if (!label) return;
  if (!me) {
    label.hidden = true;
    if (login) login.hidden = false;
    if (out) out.hidden = true;
    return;
  }
  label.textContent = me.email || '로그인됨';
  label.title = '이 앱에 로그인한 계정';
  label.hidden = false;
  if (login) login.hidden = true;
  if (out) out.hidden = false;
}

function setActiveNav(where) {
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.setAttribute('aria-current', String(b.dataset.nav === where));
  });
}

async function route() {
  if (routing) { pendingRoute = true; return; }
  routing = true;
  const prev = cleanup;
  cleanup = null;
  try {
    if (prev) await prev();
    const h = location.hash.replace(/^#\/?/, '');
    const book = /^book\/(\d+)$/.exec(h);
    if (book) {
      setActiveNav('studio');
      cleanup = await openStudio(app, { bookId: Number(book[1]), me, ctx });
    } else if (h === 'demo' || h === 'sample') {
      setActiveNav('studio');
      cleanup = openDemo(app, { me, ctx });
    } else {
      setActiveNav('shelf');
      await renderShelf(app, { ...ctx, me });
    }
    window.scrollTo({ top: 0 });
  } catch (err) {
    app.innerHTML = `<div class="empty"><b>화면을 그리지 못했습니다</b><p>${esc(err.message)}</p><button class="btn" id="home-retry">책장으로</button></div>`;
    document.getElementById('home-retry')?.addEventListener('click', () => { location.hash = '#/'; });
  } finally {
    routing = false;
    if (pendingRoute) { pendingRoute = false; route(); }
  }
}

document.getElementById('login-btn')?.addEventListener('click', () => loginWithGoogle());
document.getElementById('logout-btn')?.addEventListener('click', async () => {
  await (cleanup?.());
  cleanup = null;
  await logout();
  toast('이 앱에서 로그아웃했습니다.');
  location.hash = '#/';
  route();
});
document.querySelector('[data-nav="shelf"]')?.addEventListener('click', () => { if (location.hash === '#/' || !location.hash) route(); else location.hash = '#/'; });

onUserChange(async (user) => {
  const was = me?.id;
  me = user;
  renderWho();
  if (was === (user?.id ?? null)) return;
  // 로그인·로그아웃하면 지금 화면을 다시 그린다(편집 중 저장은 화면이 스스로 flush).
  await route();
});

window.addEventListener('hashchange', () => { route(); });

async function boot() {
  applyAppInfo(' · BMR APPS').catch(() => {});
  // 저장된 로그인을 먼저 읽어 '로그인 안 된 화면'이 잠깐 스치는 것을 막는다
  try {
    const { data } = await supabase.auth.getSession();
    me = data?.session?.user ?? null;
  } catch { me = null; }
  renderWho();
  if (!location.hash) location.hash = '#/';
  await route();
}

boot();
