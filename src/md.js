// 교재 원고 마크다운 — 우리 앱에 맞춘 작은 해석기
// · 표준 마크다운(제목·굵게·기울임·목록·표·인용·구분선)과
//   교재용 '상자' 문법(:::개념 / :::활동 / :::팁 / :::질문)을 해석한다.
// · 모든 글자는 먼저 HTML 을 막고(escape) 우리가 만든 태그만 넣는다 → 원고에 섞인 태그가 실행되지 않는다.
import { esc } from './ui.js';

const BOX = {
  concept: { label: '개념', cls: 'concept' },
  activity: { label: '활동지', cls: 'activity' },
  tip: { label: '교사 팁', cls: 'tip' },
  question: { label: '도입 질문', cls: 'question' },
};
const ALIAS = {
  개념: 'concept', 개념상자: 'concept', concept: 'concept',
  활동: 'activity', 활동지: 'activity', activity: 'activity',
  팁: 'tip', 교사팁: 'tip', tip: 'tip',
  질문: 'question', 도입질문: 'question', question: 'question',
};
export const BOX_LABEL = { concept: '개념 상자', activity: '활동지 상자', tip: '교사 팁 상자', question: '도입 질문 상자' };

function inline(text) {
  let t = esc(String(text ?? ''));
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[\s(,.'"“”‘’\-])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  t = t.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  t = t.replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return t;
}

function boxHtml(type, title, innerHtml) {
  const b = BOX[type] || BOX.concept;
  const t = title ? `<span class="box-title">${inline(title)}</span>` : '';
  return `<div class="box box-${b.cls}"><div class="box-head"><span class="box-tag">${b.label}</span>${t}</div><div class="box-body">${innerHtml}</div></div>`;
}

/** 마크다운 → 블록 배열. 각 블록은 { tag, html, keep } (keep: 제목처럼 다음 내용과 붙여야 하는 블록) */
export function parseBlocks(src, opts = {}) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const push = (tag, html, keep = false) => out.push({ tag, html, keep });

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) { i++; continue; }

    if (t === ':::') { i++; continue; }

    // 상자(:::종류 제목 … :::)
    const mBox = /^:::([^\s:]+)\s*(.*)$/.exec(t);
    if (mBox && !opts.inBox) {
      const type = ALIAS[mBox[1].toLowerCase()] || ALIAS[mBox[1]] || 'concept';
      const title = mBox[2] || '';
      const inner = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') { inner.push(lines[i]); i++; }
      i++;
      const body = renderBlocks(inner.join('\n'), { inBox: true });
      if (type === 'question') {
        const q = inner.join(' ').trim();
        push('box', `<div class="box box-question"><div class="box-head"><span class="box-tag">도입 질문</span>${title ? `<span class="box-title">${inline(title)}</span>` : ''}</div><div class="box-body"><p class="q-big">${inline(q).replace(/\n+/g, '<br>')}</p></div></div>`);
      } else {
        push('box', boxHtml(type, title, body));
      }
      continue;
    }

    // 제목
    const mH = /^(#{1,4})\s+(.*)$/.exec(t);
    if (mH) {
      const lvl = Math.min(mH[1].length + 1, 4); // # → h2, ## → h3 (단원 제목이 h1 자리를 차지하므로)
      push('h' + lvl, `<h${lvl}>${inline(mH[2])}</h${lvl}>`, true);
      i++;
      continue;
    }

    // 구분선
    if (/^(---+|\*\*\*+|___+)$/.test(t)) { push('hr', '<hr class="md-hr">'); i++; continue; }

    // 인용
    if (t.startsWith('>')) {
      const buf = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { buf.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      push('quote', `<blockquote>${inline(buf.join(' '))}</blockquote>`);
      continue;
    }

    // 표 (| 머리 | … | / |---|---|)
    if (t.startsWith('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(lines[i + 1])) {
      const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const head = cells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i++; }
      const th = head.map((c) => `<th>${inline(c)}</th>`).join('');
      const tb = rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
      push('table', `<div class="tbl"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`);
      continue;
    }

    // 목록 (들여쓴 줄은 앞 항목의 하위 목록으로)
    if (/^([-*+]|\d{1,2}[.)])\s+/.test(t)) {
      const ordered = /^\d/.test(t);
      const items = [];
      while (i < lines.length) {
        const rawLine = lines[i];
        const lt = rawLine.trim();
        if (!lt) {
          if (i + 1 < lines.length && /^([-*+]|\d{1,2}[.)])\s+/.test(lines[i + 1].trim())) { i++; continue; }
          break;
        }
        const indent = rawLine.length - rawLine.trimStart().length;
        const mm = /^([-*+]|\d{1,2}[.)])\s+(.*)$/.exec(lt);
        if (mm && indent >= 2 && items.length) {
          const last = items[items.length - 1];
          last.subs.push({ text: mm[2], ordered: /^\d/.test(lt) });
          i++;
          continue;
        }
        if (mm) {
          items.push({ text: mm[2], ordered: /^\d/.test(lt), subs: [] });
          i++;
          continue;
        }
        if (indent >= 2 && items.length) { items[items.length - 1].text += ' ' + lt; i++; continue; }
        break;
      }
      const tag = ordered ? 'ol' : 'ul';
      const li = (it) => {
        const sub = it.subs.length
          ? `<${it.subs[0].ordered ? 'ol' : 'ul'} class="sub">${it.subs.map((s) => `<li>${inline(s.text)}</li>`).join('')}</${it.subs[0].ordered ? 'ol' : 'ul'}>`
          : '';
        return `<li>${inline(it.text)}${sub}</li>`;
      };
      push(tag, `<${tag}>${items.map(li).join('')}</${tag}>`);
      continue;
    }

    // 문단
    const buf = [t];
    i++;
    while (i < lines.length) {
      const lt = lines[i].trim();
      if (!lt) break;
      if (/^(#{1,4}\s|:::|>)/.test(lt)) break;
      if (/^([-*+]|\d{1,2}[.)])\s+/.test(lt)) break;
      if (/^(---+|\*\*\*+|___+)$/.test(lt)) break;
      if (lt.startsWith('|')) break;
      buf.push(lt);
      i++;
    }
    push('p', `<p>${inline(buf.join(' '))}</p>`);
  }
  return out;
}

/** 블록 배열 → HTML 문자열 */
export function renderBlocks(src, opts = {}) {
  return parseBlocks(src, opts).map((b) => b.html).join('');
}

/** 마크다운 전체 → HTML (편집기 미리보기·검토용) */
export function renderHTML(src) {
  return `<div class="md">${renderBlocks(src)}</div>`;
}

/** 원고에서 상자 종류별 개수 (통계 표시용) */
export function countBoxes(src) {
  const m = String(src ?? '').match(/^:::[^\s:]+/gm) || [];
  return m.length;
}
