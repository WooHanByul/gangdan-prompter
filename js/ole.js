// 한글(.hwp)과 옛 Word(.doc) 파일에서 글자만 꺼낸다.
// 두 형식 모두 "파일 안의 폴더" 구조(OLE 복합 문서)이며, 그 안의 흐름(stream)을 읽는다.

import { inflateRaw } from './inflate.js?v=5';

const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const broken = () => new Error('파일이 손상되었거나 지원하지 않는 형식입니다.');

export const isOle = (b) => b.length > 512 && u32(b, 0) === 0xe011cfd0 && u32(b, 4) === 0xe11ab1a1;

// → Map('BodyText/Section0' → () => Uint8Array)
export function oleStreams(b) {
  if (!isOle(b)) throw broken();
  const size = 1 << u16(b, 30), miniSize = 1 << u16(b, 32), cutoff = u32(b, 56);
  const sector = (n) => {
    const at = (n + 1) * size;
    if (at >= b.length) throw broken();
    return b.subarray(at, at + size);
  };
  // FAT: 각 칸이 다음 칸의 번호
  const fatSectors = [];
  for (let i = 0; i < 109; i++) fatSectors.push(u32(b, 76 + i * 4));
  for (let next = u32(b, 68), n = u32(b, 72); n > 0 && next < 0xfffffffa; n--) {
    const s = sector(next);
    for (let i = 0; i < size / 4 - 1; i++) fatSectors.push(u32(s, i * 4));
    next = u32(s, size - 4);
  }
  const table = (sectors) => sectors.flatMap((n) => { const s = sector(n); return Array.from({ length: s.length / 4 }, (_, i) => u32(s, i * 4)); });
  const fat = table(fatSectors.slice(0, u32(b, 44)));
  const chain = (start, next) => {
    const list = [];
    for (let n = start; n < 0xfffffffa; n = next[n]) {
      if (list.length > next.length) throw broken();
      list.push(n);
    }
    return list;
  };
  const join = (parts, length) => {
    const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out.subarray(0, length ?? out.length);
  };
  const read = (start, length) => join(chain(start, fat).map(sector), length);

  const dir = read(u32(b, 48));
  const entries = [];
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const e = dir.subarray(at, at + 128);
    const nameLength = Math.max(0, Math.min(64, u16(e, 64)) - 2);
    entries.push({
      name: new TextDecoder('utf-16le').decode(e.subarray(0, nameLength)),
      type: e[66], left: u32(e, 68), right: u32(e, 72), child: u32(e, 76), start: u32(e, 116), size: u32(e, 120),
    });
  }
  // 작은 흐름은 최상위 항목 안의 작은 칸에 모여 있다
  const miniFat = table(chain(u32(b, 60), fat));
  const mini = read(entries[0].start, entries[0].size);
  const readMini = (start, length) => join(chain(start, miniFat).map((n) => mini.subarray(n * miniSize, (n + 1) * miniSize)), length);

  const streams = new Map(), seen = new Set();
  const walk = (i, path) => {
    const e = entries[i];
    if (!e || seen.has(i)) return;
    seen.add(i);
    walk(e.left, path);
    walk(e.right, path);
    if (e.type === 1) walk(e.child, `${path}${e.name}/`);
    if (e.type === 2) streams.set(path + e.name, () => (e.size < cutoff ? readMini(e.start, e.size) : read(e.start, e.size)));
  };
  walk(entries[0].child, '');
  return streams;
}

// ── 한글 .hwp (5.0) ──
const PARA_HEADER = 66, PARA_TEXT = 67;
// 한 칸만 차지하는 제어 문자. 나머지 32 미만은 여덟 칸을 차지한다
const SINGLE = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31]);

function paraText(data) {
  let out = '';
  for (let i = 0; i + 1 < data.length; i += 2) {
    const c = u16(data, i);
    if (c >= 32) { out += String.fromCharCode(c); continue; }
    if (c === 9) out += '\t';
    else if (c === 10) out += '\n';
    else if (c === 24) out += '-';
    else if (c === 30 || c === 31) out += ' ';
    if (!SINGLE.has(c)) i += 14;
  }
  return out;
}

export function hwpSection(data) {
  const lines = [];
  for (let at = 0; at + 4 <= data.length;) {
    const head = u32(data, at);
    const tag = head & 0x3ff;
    let length = head >>> 20;
    at += 4;
    if (length === 0xfff) { length = u32(data, at); at += 4; }
    if (tag === PARA_HEADER) lines.push('');
    else if (tag === PARA_TEXT) {
      const text = paraText(data.subarray(at, at + length));
      if (lines.length) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    at += length;
  }
  return lines;
}

export function hwpLines(bytes) {
  const streams = oleStreams(bytes);
  const header = streams.get('FileHeader')?.();
  if (!header || !new TextDecoder().decode(header.subarray(0, 17)).startsWith('HWP Document File')) throw broken();
  const flags = u32(header, 36);
  if (flags & 2) throw new Error('암호가 걸린 한글 문서는 읽지 못합니다. 암호를 풀어 다시 저장해 주세요.');
  if (flags & 4) throw new Error('배포용 한글 문서는 읽지 못합니다. 원본 문서를 올려 주세요.');
  const lines = [];
  for (let n = 0; streams.has(`BodyText/Section${n}`); n++) {
    const raw = streams.get(`BodyText/Section${n}`)();
    lines.push(...hwpSection(flags & 1 ? inflateRaw(raw) : raw));
  }
  return lines;
}

// ── 옛 Word .doc (97~2003) ──
export function docLines(bytes) {
  const streams = oleStreams(bytes);
  const main = streams.get('WordDocument')?.();
  if (!main || u16(main, 0) !== 0xa5ec) throw broken();
  const flags = u16(main, 10);
  if (flags & 0x100) throw new Error('암호가 걸린 Word 문서는 읽지 못합니다.');
  const table = streams.get(flags & 0x200 ? '1Table' : '0Table')?.();
  if (!table) throw broken();
  const total = u32(main, 0x4c); // 본문 글자 수 (머리말·각주 제외)
  let at = u32(main, 0x1a2);
  const end = at + u32(main, 0x1a6);
  while (at < end && table[at] === 1) at += 3 + u16(table, at + 1);
  if (table[at] !== 2) throw broken();
  const count = (u32(table, at + 1) - 4) / 12;
  const cps = at + 5, pieces = cps + (count + 1) * 4;
  let text = '';
  for (let i = 0; i < count && text.length < total; i++) {
    const length = u32(table, cps + (i + 1) * 4) - u32(table, cps + i * 4);
    const fc = u32(table, pieces + i * 8 + 2);
    const narrow = Boolean(fc & 0x40000000);
    const from = narrow ? (fc & 0x3fffffff) / 2 : fc;
    const raw = main.subarray(from, from + length * (narrow ? 1 : 2));
    text += new TextDecoder(narrow ? 'windows-1252' : 'utf-16le').decode(raw);
  }
  return text.slice(0, total)
    .replace(/\x13[^\x13\x14\x15]*\x14?/g, '') // 필드 명령은 버리고 보이는 결과만
    .replace(/[\r\x07\x0c]/g, '\n')
    .replace(/\x0b/g, '\n')
    .replace(/[\x00-\x08\x0e-\x1f]/g, '')
    .split('\n');
}
