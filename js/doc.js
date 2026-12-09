// 원고 HTML 다루기: 안전한 태그만 남기고, 대지(H2)와 문단(DIV)의 평평한 목록으로 만든다
import { splitMarks } from './cue.js?v=4';
import { parseMinutes } from './timing.js?v=4';

const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'SPAN', 'FONT']);
const BLOCK = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'LI', 'UL', 'OL', 'TABLE', 'TR', 'BLOCKQUOTE']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'TEMPLATE']);

export function sanitize(html) {
  // 별도 문서에서 해석하므로 스크립트나 이미지가 실행·요청되지 않는다
  const source = new DOMParser().parseFromString(html || '', 'text/html').body;
  const out = document.createElement('div');
  let line = null;
  const flush = () => { line = null; };
  const target = () => {
    if (!line) { line = document.createElement('div'); out.append(line); }
    return line;
  };
  const inline = (node, to) => {
    const el = document.createElement(node.tagName === 'FONT' ? 'span' : node.tagName);
    for (const p of ['color', 'backgroundColor', 'fontWeight', 'fontStyle']) if (node.style[p]) el.style[p] = node.style[p];
    if (node.tagName === 'FONT' && node.getAttribute('color')) el.style.color = node.getAttribute('color');
    to.append(el);
    return el;
  };
  // wrap: 지금 서식을 새 문단에서도 이어 가는 함수
  const walk = (from, wrap) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!line && !node.textContent.trim()) continue;
        wrap(target()).append(node.textContent);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || DROP.has(node.tagName)) continue;
      if (node.tagName === 'BR') {
        if (!line) target();
        line.append(document.createElement('br'));
        if (line.textContent) { line.lastChild.remove(); flush(); }
        continue;
      }
      if (node.tagName === 'H2') {
        flush();
        const h = document.createElement('h2');
        h.className = 'mk';
        h.textContent = node.textContent.trim();
        if (/^\d+$/.test(node.dataset.sec || '')) h.dataset.sec = node.dataset.sec;
        if (node.dataset.skip === '1') h.dataset.skip = '1';
        out.append(h);
        continue;
      }
      if (BLOCK.has(node.tagName)) { flush(); walk(node, wrap); flush(); continue; }
      if (!INLINE.has(node.tagName)) { walk(node, wrap); continue; }
      let made = null, madeIn = null;
      walk(node, (to) => {
        const parent = wrap(to);
        if (madeIn !== to) { made = inline(node, parent); madeIn = to; }
        return made;
      });
    }
  };
  walk(source, (to) => to);
  return out.innerHTML;
}

export const toElement = (html) => {
  const el = document.createElement('div');
  el.innerHTML = sanitize(html);
  return el;
};

// 대지의 정한 시간(초): 화면에서 정한 값이 먼저, 없으면 이름의 "(3분)"
export const headingSec = (h) => (h.dataset.sec ? Number(h.dataset.sec) : parseMinutes(h.textContent));

// 마커·[지시]·{표시}를 뺀 말하는 글
export function spokenText(root) {
  const lines = [];
  for (const block of root.children) {
    if (block.classList.contains('mk')) continue;
    const state = { open: '', name: '' };
    lines.push(splitMarks(block.textContent, state).filter((s) => s.type === 'say').map((s) => s.text).join('').replace(/\s+/g, ' ').trim());
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 불러온 글 → 원고. "# 서론 (3분)" 처럼 시작하는 줄은 대지가 된다
export function textToHtml(text) {
  const el = document.createElement('div');
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const head = line.match(/^\s*#{1,3}\s+(.+)$/);
    const node = document.createElement(head ? 'h2' : 'div');
    if (head) { node.className = 'mk'; node.textContent = head[1].trim(); }
    else if (line) node.textContent = line;
    else node.append(document.createElement('br'));
    el.append(node);
  }
  return el.innerHTML;
}
