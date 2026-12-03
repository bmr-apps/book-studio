// book-studio-fn — 별무리 교재 스튜디오 서버 함수
// main 에 올리면 '서버 함수 자동 배포'가 켜져 있을 때 검사 뒤 자동 배포됩니다.
// AI 키는 허브(hub-ai)에만 있고, 이 함수는 이 앱 신분(BOOK_STUDIO_AI_TOKEN)만 증명합니다.
//
// 주소: https://psupfmarnyxontorftio.supabase.co/functions/v1/book-studio-fn/<경로>
//   GET  /health     DB·AI 준비 상태 (허브 운영 현황이 읽는 표준 모양)
//   GET  /hello      부른 사람(user)과 비밀값 설정 여부
//   POST /ai/draft   (로그인 필요) 교재 단원 초안·원고 다듬기
//                    { mode?: 'draft' | 'polish', topic, notes?, subject?, target?, title?, existing? }
import { askHubAi, checkHubAuth, healthJson, type HubUser } from './lib/hub.ts';

const FN = 'book-studio-fn';
const SCHEMA = 'book_studio';
const APP_SLUG = 'book-studio';
const PREFIX = 'BOOK_STUDIO_';
const ORIGINS = ['https://apps.bmrschool.net', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

const secret = (name: string) => Deno.env.get(PREFIX + name) ?? '';

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600', Vary: 'Origin',
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

type User = HubUser | null;
const getUser = (req: Request): Promise<User> => checkHubAuth(req);
const route = (req: Request) => {
  const p = new URL(req.url).pathname; const i = p.indexOf('/' + FN);
  return (i < 0 ? '/' : p.slice(i + FN.length + 1)).replace(/\/+$/, '') || '/';
};
const clip = (v: unknown, max: number) => String(typeof v === 'string' ? v : '').trim().slice(0, max);
const bearerOf = (req: Request) => /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]?.trim() ?? '';

// ---------------------------------------------------------------- 프롬프트
// 고정 뼈대: 도입 질문 → 핵심 개념 → 학생 활동지 → 교사 팁/평가
const SKELETON = `## 도입 질문
:::질문
(수업을 여는 질문 1~2개)
:::

## 핵심 개념
(개념 설명 2~4문단. 필요하면 ## 소제목으로 나눈다)

:::개념 (개념 이름)
(꼭 기억할 한 가지를 두세 문장으로)
:::

## 학생 활동지
:::활동지 (활동 이름)
- 활동 목표:
- 준비물:
- 순서: 1) … 2) … 3) …
- 적어 보기: (학생이 직접 쓸 빈칸·표)
:::

## 교사 팁과 평가
:::팁
(수업 운영 팁: 시간 배분, 흔한 오해, 준비물 등)
:::

- 평가 기준 1:
- 평가 기준 2:
- 평가 기준 3:`;

const STYLE_RULES = `지켜야 할 규칙:
- 한국어로 쓴다. 학생에게 말하듯 쉽고 분명하게, 문장은 짧게 쓴다.
- 결과는 마크다운 본문만 낸다. 코드블록(\`\`\`)으로 전체를 감싸지 않는다.
- 상자 문법을 그대로 쓴다: 줄에 \`:::질문\` \`:::개념\` \`:::활동지\` \`:::팁\` 을 쓰고 내용을 적은 뒤 \`:::\` 로 닫는다.
- 확인되지 않은 사실·통계·인용을 만들지 않는다. 모르면 일반적인 원리로만 설명한다.
- 분량은 공백 포함 1,800~2,600자(교재 2~3쪽)로 맞춘다.`;

const POLISH_SYSTEM = `너는 별무리학교 교육연구소의 교재 편집자다. 교사가 쓴 단원 원고를 교재 문체로 다듬는다.
- 뜻·구조·순서·상자 문법(\`:::질문\` \`:::개념\` \`:::활동지\` \`:::팁\`)을 그대로 둔다. 원고에 쓰인 상자 표시 글자를 바꾸지 않는다.
- 문장을 짧고 분명하게, 학생이 읽기 쉽게 고친다. 맞춤법과 띄어쓰기를 바로잡는다.
- 새로운 사실·예시·통계를 더하지 않는다. 빠진 곳은 그대로 둔다.
- 결과는 다듬은 원고 전체만 낸다. 설명·인사말·코드블록으로 감싸기를 붙이지 않는다.
- 원고 밖의 메타 정보(단원 제목·과목·대상)는 참고만 하고 결과에 옮겨 적지 않는다.`;

function draftSystem(subject: string, target: string) {
  return `너는 별무리학교 교육연구소의 교재 편집자다. 교사가 준 수업 메모로 ${target || '고등부'} ${subject || ''} 교재의 한 단원 원고를 쓴다.
아래 뼈대를 반드시 이 순서와 제목으로 지킨다. 뼈대의 괄호 안 설명은 실제 내용으로 바꾼다.

${SKELETON}

${STYLE_RULES}`;
}

function stripFence(text: string) {
  let t = text.trim();
  const m = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i.exec(t);
  if (m) t = m[1].trim();
  return t;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.includes(o)) return json(req, 403, { error: '허용되지 않은 출처입니다.' });
  const path = route(req);
  try {
    if (path === '/health') {
      return json(req, 200, healthJson(true, { ai_hub: Boolean(secret('AI_TOKEN')) }));
    }
    const user = await getUser(req);
    if (path === '/hello') {
      return json(req, 200, { app: SCHEMA, user, ai_token_set: Boolean(secret('AI_TOKEN')), time: new Date().toISOString() });
    }

    if (path === '/ai/draft' || path === '/ai') {
      if (req.method !== 'POST') return json(req, 405, { error: 'POST 로 불러 주세요.' });
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });

      const raw = await req.text();
      if (raw.length > 60_000) return json(req, 413, { error: '요청이 너무 큽니다 (원고는 40,000자까지).' });
      let b: Record<string, unknown>;
      try { b = JSON.parse(raw) as Record<string, unknown>; } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }

      const mode = b.mode === 'polish' ? 'polish' : 'draft';
      const topic = clip(b.topic, 300);
      const title = clip(b.title, 160);
      const notes = clip(b.notes, 12_000);
      const subject = clip(b.subject, 60);
      const target = clip(b.target, 60);
      const existing = clip(b.existing, 40_000);

      if (!secret('AI_TOKEN')) {
        return json(req, 503, {
          error: 'AI 도우미가 아직 준비되지 않았습니다 (BOOK_STUDIO_AI_TOKEN 없음). 허브 → 내 서비스 → 이 앱 → 개발자 셀프서비스 → 🤖 앱 AI 에서 토큰을 발급해 주세요.',
          code: 'ai_token_missing',
        });
      }

      let system: string;
      let prompt: string;
      if (mode === 'polish') {
        if (existing.length < 20) return json(req, 400, { error: '다듬을 원고가 너무 짧습니다.' });
        system = POLISH_SYSTEM;
        prompt = `[원고]\n${existing}\n[/원고]\n\n(참고: 단원 제목 ${title || '(없음)'} · 과목 ${subject || '(없음)'} · 대상 ${target || '(없음)'} — 이 줄은 결과에 쓰지 않는다.)`;
      } else {
        if (topic.length < 2) return json(req, 400, { error: '주제나 수업 메모를 조금 더 적어 주세요.' });
        system = draftSystem(subject, target);
        prompt = `교재 정보\n- 과목·영역: ${subject || '(정하지 않음)'}\n- 대상: ${target || '(정하지 않음)'}\n- 단원 제목(있으면): ${title || '(정하지 않음)'}\n- 주제: ${topic}\n\n교사의 수업 메모·자료:\n${notes || '(없음 — 주제에 맞게 구성해도 된다)'}\n\n위 뼈대로 이 단원 원고를 써 줘.`;
      }

      const ask = { system, prompt, max_tokens: 3200, temperature: mode === 'polish' ? 0.3 : 0.65 };
      const userToken = bearerOf(req);
      try {
        let ai;
        let via = 'app';
        try {
          ai = await askHubAi(ask);
        } catch (e) {
          // 앱 AI 토큰이 허브에서 인정되지 않을 때, 부른 교사의 로그인 토큰으로 한 번 더 시도한다.
          // (허브 관리자·이 앱 담당 개발자에게만 통한다. 일반 교사는 앱 토큰이 바로잡혀야 한다.)
          const m = String((e as Error)?.message ?? e);
          if (userToken && /AI 토큰|로그인이 필요|401|권한|거절/i.test(m)) {
            ai = await askHubAi({ ...ask, slug: APP_SLUG }, { authToken: userToken });
            via = 'user';
          } else {
            throw e;
          }
        }
        const text = stripFence(ai.text);
        if (!text) return json(req, 502, { error: 'AI가 빈 답을 보냈습니다. 다시 시도해 주세요.' });
        return json(req, 200, { text, model: ai.model, provider: ai.provider, tokens: ai.tokens, mode, via });
      } catch (e) {
        const msg = String((e as Error)?.message ?? e);
        console.error(FN, 'ai', msg.slice(0, 300));
        if (/AI 토큰 또는 로그인이 필요/.test(msg)) {
          return json(req, 503, {
            error: '앱 AI 토큰이 허브에서 인정되지 않았습니다. 허브 → 내 서비스 → 이 앱 → 개발자 셀프서비스 → 🤖 앱 AI 에서 토큰을 다시 발급한 뒤, 서버 함수를 다시 배포해 주세요.',
            code: 'ai_token_rejected',
          });
        }
        const tokenIssue = /토큰|token|발급|allowlist|허용|한도|quota/i.test(msg);
        return json(req, tokenIssue ? 503 : 502, {
          error: tokenIssue
            ? `AI 도우미가 허브에서 거절되었습니다: ${msg.slice(0, 240)}`
            : `AI 도우미 호출에 실패했습니다: ${msg.slice(0, 240)}`,
        });
      }
    }

    return json(req, 404, { error: '없는 경로입니다.' });
  } catch (e) {
    console.error(FN, (e as { code?: string })?.code ?? '', (e as Error)?.message ?? e);
    return json(req, 500, { error: '서버 오류가 났습니다.', code: (e as { code?: string })?.code });
  }
});
