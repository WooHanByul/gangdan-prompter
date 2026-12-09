// 넘김 단위, 요점 보기, 리모컨·페달 키 (화면과 무관)

export const BULLET = /^\s*(?:[-•·▶▷■□◆◇○●*]|[①-⑳]|\d{1,2}[.)]\s|[가-하][.)]\s|(?:첫|둘|셋|넷)째)/;

// blocks: [{section, text, bold, cue, heading}] → 요점 보기에서 보일지.
// 대지 제목, 굵은 글, 글머리표 줄, 표시({…})가 있는 줄을 보인다. 그런 줄이 없는 대지는 첫 문단을 보인다.
export function pickPoints(blocks) {
  const shown = blocks.map((b) => Boolean(b.heading || b.bold || b.cue || BULLET.test(b.text)));
  const covered = new Set(blocks.filter((b, i) => shown[i] && !b.heading && (b.bold || BULLET.test(b.text))).map((b) => b.section));
  blocks.forEach((b, i) => {
    // 표시나 지시만 있는 줄은 첫 문단으로 치지 않는다
    if (covered.has(b.section) || b.heading || !b.text.replace(/\{[^}]*\}|\[[^\]]*\]/g, '').trim()) return;
    shown[i] = true;
    covered.add(b.section);
  });
  return shown;
}

// lines: [{c, block}] 화면의 줄 → 한 번 넘길 때마다 멈추는 위치.
// 문단마다 멈추고, 긴 문단은 perStep 줄마다 나눈다.
export function stepList(lines, perStep) {
  const steps = [];
  let block = null, count = 0;
  for (const line of lines) {
    if (line.block !== block || count >= perStep) {
      steps.push(line.c);
      block = line.block;
      count = 0;
    }
    count++;
  }
  return steps;
}
export const nextStep = (steps, pos, end) => steps.find((c) => c > pos + 0.5) ?? end;
export const prevStep = (steps, pos) => [...steps].reverse().find((c) => c < pos - 0.5) ?? steps[0] ?? 0;

// 블루투스 프레젠터·페달은 키보드처럼 동작한다
export function keyAction(key, mode) {
  if (['PageDown', 'ArrowRight', 'ArrowDown'].includes(key)) return 'next';
  if (['PageUp', 'ArrowLeft', 'ArrowUp'].includes(key)) return 'prev';
  if (key === ' ' || key === 'Enter') return mode === 'touch' ? 'next' : 'toggle';
  if (key === 'b' || key === 'B' || key === 'ㅠ' || key === '.') return 'blank';
  if (key === 'Escape') return 'escape';
  return null;
}
