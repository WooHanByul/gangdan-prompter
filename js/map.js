// 요점 다이어그램의 자료 (화면과 무관). 직접 고친 다이어그램은 원고에 map: [{name, keys, tone, anchor, at}]로 저장한다.
// anchor는 시작 문단의 앞 글자, at은 그 문단의 순번이라 원고를 고쳐도 자리를 다시 찾는다.

export const TONES = ['기', '승', '전', '결', '예화'];
const STORY = 4;

// 칸마다의 색 번호. 정하지 않은 칸은 제목에 '예화'가 있으면 예화,
// 나머지는 처음이 '기', 끝이 '결', 사이가 차례로 '승'·'전'. 예화 칸은 차례에서 뺀다.
export function tonesFor(nodes) {
  const tones = nodes.map((n) => n.tone ?? (/예화/.test(n.name) ? STORY : null));
  const count = tones.filter((t) => t !== STORY).length;
  let i = 0;
  return tones.map((t) => {
    if (t === STORY) return t;
    const auto = count < 2 ? 0 : Math.round((i * 3) / (count - 1));
    i++;
    return t ?? auto;
  });
}

export const anchorOf = (text) => String(text).trim().slice(0, 40);

export const splitKeys = (text) => String(text).split(/[,，、\n]/).map((k) => k.trim()).filter(Boolean).slice(0, 8);

// 저장·불러온 자료를 믿을 수 있는 모양으로 고친다
export function cleanMap(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).map((n) => ({
    name: String(n?.name ?? '').slice(0, 60),
    keys: Array.isArray(n?.keys) ? splitKeys(n.keys.join(',')) : [],
    tone: TONES[n?.tone] && Number.isInteger(n.tone) ? n.tone : null,
    anchor: anchorOf(n?.anchor ?? ''),
    at: Number.isInteger(n?.at) && n.at >= 0 ? n.at : 0,
  }));
}

// texts: 문단마다의 글. 앞 글자가 같은 문단 가운데 원래 순번에 가장 가까운 것
export function findBlock(texts, entry) {
  let best = -1;
  if (entry.anchor) {
    texts.forEach((t, i) => {
      if (anchorOf(t) === entry.anchor && (best < 0 || Math.abs(i - entry.at) < Math.abs(best - entry.at))) best = i;
    });
  }
  return best >= 0 ? best : Math.max(0, Math.min(texts.length - 1, entry.at));
}
