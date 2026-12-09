// 설교·강의 시간 배분 계산 (화면과 무관)

const IN_NAME = /[(（]\s*(?:(\d+(?:\.\d+)?)\s*분)?\s*(?:(\d+)\s*초)?\s*[)）]/;

// 대지 이름의 "(3분)", "(2분 30초)" → 초. 없으면 null
export function parseMinutes(name) {
  const m = String(name).match(IN_NAME);
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  return Math.round(Number(m[1] || 0) * 60 + Number(m[2] || 0));
}
export const plainName = (name) => (parseMinutes(name) === null ? String(name) : String(name).replace(IN_NAME, '')).trim();

// sections: [{chars, sec: 정한 시간 또는 null}] → 대지마다 배정 시간(초).
// 정하지 않은 대지는 남은 시간을 글자 수에 비례해 나눈다.
export function allocate(sections, totalSec, cpm) {
  const fixed = sections.reduce((a, s) => a + (s.sec ?? 0), 0);
  const freeChars = sections.reduce((a, s) => a + (s.sec === null ? s.chars : 0), 0);
  const rest = totalSec - fixed;
  return sections.map((s) => {
    if (s.sec !== null) return s.sec;
    if (!s.chars) return 0;
    return rest > 0 ? (rest * s.chars) / freeChars : (s.chars / cpm) * 60; // 남은 시간이 없으면 읽는 속도로
  });
}

// sections: [{start, end, budget, skipped}] — start·end 는 읽는 글자 위치
export function progress(sections, pos, elapsed, totalSec) {
  let current = 0;
  sections.forEach((s, i) => { if (s.start <= pos + 0.5) current = i; });
  let before = 0, remaining = 0;
  sections.forEach((s, i) => {
    const budget = s.skipped ? 0 : s.budget;
    if (i < current) { before += budget; return; }
    if (i > current) { remaining += budget; return; }
    const done = s.end > s.start ? Math.max(0, Math.min(1, (pos - s.start) / (s.end - s.start))) : 0;
    before += budget * done;
    remaining += budget * (1 - done);
  });
  const sectionEnd = sections.slice(0, current + 1).reduce((a, s) => a + (s.skipped ? 0 : s.budget), 0);
  // over > 0 이면 지금 속도로는 목표 시간보다 늦게 끝난다
  return { current, sectionEnd, over: elapsed + remaining - totalSec, planned: before };
}

export function clock(sec) {
  const s = Math.round(Math.abs(sec));
  return `${sec < 0 && s ? '-' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function overText(over) {
  if (Math.abs(over) < 30) return { text: '계획대로', level: 'ok' };
  return over > 0 ? { text: `${clock(over)} 초과 예상`, level: over >= 120 ? 'late' : 'warn' } : { text: `${clock(-over)} 여유`, level: 'early' };
}
