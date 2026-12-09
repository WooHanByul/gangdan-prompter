// 압축(deflate) 풀기. 한글(.hwp) 파일은 압축 뒤에 여분의 글자가 붙어 있어
// 브라우저의 DecompressionStream이 오류를 내므로, 끝 표시까지만 읽는 방식을 직접 둔다.

const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTS = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// 부호 길이 목록 → 길이별 개수와, 순서대로 놓은 값
function tree(lengths) {
  const count = new Array(16).fill(0), offset = new Array(16).fill(0), value = [];
  for (const n of lengths) count[n]++;
  count[0] = 0;
  for (let i = 1; i < 16; i++) offset[i] = offset[i - 1] + count[i - 1];
  lengths.forEach((n, i) => { if (n) value[offset[n]++] = i; });
  return { count, value };
}

export function inflateRaw(data) {
  let at = 0, buffer = 0, held = 0, size = 0;
  let out = new Uint8Array(Math.max(1024, data.length * 4));
  const fail = () => new Error('압축을 풀지 못했습니다. 파일이 손상되었을 수 있습니다.');
  const bits = (n) => {
    while (held < n) {
      if (at >= data.length) throw fail();
      buffer |= data[at++] << held;
      held += 8;
    }
    const v = buffer & ((1 << n) - 1);
    buffer >>>= n;
    held -= n;
    return v;
  };
  const symbol = ({ count, value }) => {
    let code = 0, first = 0, index = 0;
    for (let n = 1; n < 16; n++) {
      code |= bits(1);
      if (code - first < count[n]) return value[index + code - first];
      index += count[n];
      first = (first + count[n]) << 1;
      code <<= 1;
    }
    throw fail();
  };
  const push = (byte) => {
    if (size === out.length) {
      if (size > 64 * 1024 * 1024) throw fail();
      const bigger = new Uint8Array(size * 2);
      bigger.set(out);
      out = bigger;
    }
    out[size++] = byte;
  };

  for (let last = 0; !last;) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) { // 압축하지 않은 덩어리
      buffer = 0;
      held = 0;
      const length = data[at] | (data[at + 1] << 8);
      at += 4;
      if (at + length > data.length) throw fail();
      for (let i = 0; i < length; i++) push(data[at++]);
      continue;
    }
    if (type === 3) throw fail();
    let literals, distances;
    if (type === 1) {
      literals = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
      distances = tree(new Array(30).fill(5));
    } else {
      const nLit = bits(5) + 257, nDist = bits(5) + 1, nCode = bits(4) + 4;
      const codeLengths = new Array(19).fill(0);
      for (let i = 0; i < nCode; i++) codeLengths[ORDER[i]] = bits(3);
      const codes = tree(codeLengths);
      const lengths = [];
      while (lengths.length < nLit + nDist) {
        const s = symbol(codes);
        if (s < 16) { lengths.push(s); continue; }
        const repeat = s === 16 ? lengths.at(-1) : 0;
        const times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        for (let i = 0; i < times; i++) lengths.push(repeat);
      }
      literals = tree(lengths.slice(0, nLit));
      distances = tree(lengths.slice(nLit));
    }
    for (let s = symbol(literals); s !== 256; s = symbol(literals)) {
      if (s < 256) { push(s); continue; }
      const length = LENGTHS[s - 257] + bits(LENGTH_BITS[s - 257]);
      const d = symbol(distances);
      const back = DISTS[d] + bits(DIST_BITS[d]);
      if (!(back <= size)) throw fail();
      for (let i = 0; i < length; i++) push(out[size - back]);
    }
  }
  return out.subarray(0, size);
}
