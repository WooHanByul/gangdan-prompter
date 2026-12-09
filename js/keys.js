// 요점 단어 고르기 (화면과 무관). 짧게 굵게 한 낱말이 먼저이고, 없으면 자주 나오는 낱말을 고른다.

const PARTICLES = ['으로부터', '에게서', '에서는', '이라는', '입니다', '으로는', '께서', '에서', '에게', '으로', '까지', '부터', '처럼', '보다', '라는', '이며', '에는', '과', '와', '은', '는', '이', '가', '을', '를', '의', '에', '께', '도', '만', '로'];
// 끝 글자가 조사처럼 보이지만 낱말의 일부인 것
const KEEP = new Set(['십자가', '아버지', '할아버지', '편지', '의지', '메시지', '에너지', '이미지', '어린이', '젊은이', '전문가', '음악가', '하늘', '마을', '가을', '오늘', '효과', '결과']);
// 서술어·꾸밈말처럼 끝나는 것은 요점 단어로 쓰지 않는다
const PREDICATE = /(니다|세요|시오|어요|아요|해요|에요|예요|네요|군요|지요|까요|시다|다|고|며|면|면서|지만|는데|은데|려고|도록|해서|하여|하는|하신|하실|되는|있는|없는|같은|위한|대한|어서|아서|게|지|없이|같이|되|고자|거니|느냐|노라|구나|한|할|된|될)$/;
const STOP = new Set(['우리', '여러분', '오늘', '이것', '그것', '저것', '그리고', '그러나', '그래서', '하지만', '때문', '정말', '아주', '모든', '어떤', '이런', '그런', '바로', '다시', '먼저', '지금', '함께', '안녕', '자신', '사람', '이제', '첫째', '둘째', '셋째', '넷째', '다섯째', '아래', '천천히', '모두', '너무', '매우', '오래', '항상', '언제나', '서로', '많이', '조금', '계속', '정말로', '속에서', '안에서', '위에서', '앞에서', '어떻게', '이렇게', '그렇게', '그들', '그가', '여러', '여러분들', '분들', '일들', '하나', '무엇', '그런데', '더불어', '안에', '들어', '얼마나', '누가']);

// 문장 부호와 조사를 뗀 낱말
export function stem(word) {
  const bare = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (KEEP.has(bare) || (bare.length > 2 && bare.endsWith('주의') && !bare.endsWith('주의의'))) return bare;
  const p = PARTICLES.find((x) => bare.endsWith(x) && bare.length - x.length >= (x === '을' || x === '를' ? 1 : 2));
  return p ? bare.slice(0, -p.length) : bare;
}

const usable = (word, label) => {
  const bare = word.replace(/[^\p{L}\p{N}]+$/u, '');
  return label.length >= 2 && !STOP.has(label) && (KEEP.has(label) || !PREDICATE.test(bare));
};

// words: 한 대지의 [{text, bold, point, block}] → [{i, label}] (원고 순서)
export function pickKeys(words, max = 4) {
  // 1) 세 낱말 이하로 굵게 한 곳
  const chosen = [];
  for (let i = 0; i < words.length;) {
    if (!words[i].bold) { i++; continue; }
    let end = i + 1;
    while (end < words.length && words[end].bold && words[end].block === words[i].block) end++;
    if (end - i <= 3) {
      for (let k = i; k < end; k++) {
        const label = k === end - 1 ? stem(words[k].text) : words[k].text;
        if (label) chosen.push({ i: k, label });
      }
    }
    i = end;
  }
  if (chosen.length) return chosen.slice(0, max * 2);

  // 2) 자주 나오고 요점 줄(굵게, 글머리표)에 있는 낱말
  const found = new Map();
  words.forEach((w, i) => {
    const label = stem(w.text);
    if (!usable(w.text, label)) return;
    const f = found.get(label) || { i, label, count: 0, point: false, noun: false };
    // 조사가 붙어 쓰였으면 명사일 가능성이 크다
    if (label !== w.text.replace(/[^\p{L}\p{N}]+$/u, '')) f.noun = true;
    if (w.point && !f.point) { f.point = true; f.i = i; }
    f.count++;
    found.set(label, f);
  });
  const score = (f) => f.count * 2 + (f.point ? 3 : 0) + (f.noun ? 2 : 0) + Math.min(f.label.length, 4) / 10;
  return [...found.values()]
    .sort((a, b) => score(b) - score(a) || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map(({ i, label }) => ({ i, label }));
}

// 다이어그램에서 지금 위치의 칸: 시작 위치가 pos를 넘지 않는 마지막 칸
export function currentNode(nodes, pos) {
  let k = 0;
  for (let i = 1; i < nodes.length; i++) if (nodes[i].start <= pos + 0.5) k = i;
  return k;
}

// 대지를 넣지 않은 긴 원고: 이어진 덩어리들을 분량이 비슷한 max개 이하의 묶음으로 나눈다
// sizes: 덩어리마다의 글자 수 → 덩어리마다의 묶음 번호
export function groupChunks(sizes, max) {
  if (sizes.length <= max) return sizes.map((_, i) => i);
  const target = sizes.reduce((sum, n) => sum + n, 0) / max;
  let group = 0, done = 0;
  return sizes.map((n) => {
    const mine = group;
    done += n;
    while (group < max - 1 && done >= target * (group + 1)) group++;
    return mine;
  });
}
