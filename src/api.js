// AI 도우미 호출 — 로그인 토큰을 붙여 book-studio-fn 으로 보낸다. 허브 AI 키는 서버에만 있다.
import { supabase, FN_URL } from './supabase.js';

export async function aiStatus() {
  try {
    const r = await fetch(`${FN_URL}/health`, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function aiDraft(payload) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('로그인이 필요합니다.');
  const r = await fetch(`${FN_URL}/ai/draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `AI 호출에 실패했습니다 (${r.status})`);
  return j;
}
