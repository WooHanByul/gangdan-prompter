// 원고 속 표시: [지시]는 화면에만, {본문 제목}·{슬라이드 3}은 누를 수 있는 표시. 둘 다 읽는 글에서 빠진다.

// state = { open: '', name: '' } 는 서식 경계를 넘어 이어지고, 문단이 끝나면 새로 만든다.
export function splitMarks(text, state) {
  const out = [];
  let buf = '';
  const kind = () => (state.open === '[' ? 'dir' : state.open === '{' ? 'cue' : 'say');
  const push = (extra) => { if (buf || extra) out.push({ type: kind(), text: buf, ...extra }); buf = ''; };
  for (const ch of text) {
    if (!state.open && (ch === '[' || ch === '{')) {
      push();
      state.open = ch;
      state.name = '';
      buf = ch;
    } else if ((state.open === '[' && ch === ']') || (state.open === '{' && ch === '}')) {
      buf += ch;
      push(state.open === '{' ? { name: state.name.trim() } : undefined);
      state.open = '';
    } else {
      buf += ch;
      if (state.open === '{') state.name += ch;
    }
  }
  push();
  return out;
}

export function parseCue(name) {
  const m = name.match(/^(?:슬라이드|slide)\s*(\d+)$/i);
  return m ? { kind: 'slide', n: Number(m[1]) } : { kind: 'card', title: name };
}

const key = (s) => s.replace(/\s/g, '').toLowerCase();
export const findCard = (cards, title) => (cards || []).find((c) => key(c.title) === key(title)) || null;

// 지금 위치까지 지나온 마지막 표시의 번호. 없으면 -1
export function activeCue(cues, until) {
  let k = -1;
  cues.forEach((c, i) => { if (c.c <= until) k = i; });
  return k;
}
