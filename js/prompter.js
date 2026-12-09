// 설교·강의 화면. 위치(pos)는 "읽은 글자 수"로 관리하므로 글자 크기를 바꿔도 유지된다.
import { countChars, buildIndex, matchPosition, relockPosition, interpolate, smoothDamp } from './core.js?v=5';
import { splitMarks, parseCue, findCard, activeCue } from './cue.js?v=5';
import { allocate, progress, clock, overText, plainName } from './timing.js?v=5';
import { BULLET, pickPoints, stepList, nextStep, prevStep, keyAction } from './nav.js?v=5';
import { headingSec } from './doc.js?v=5';
import { pickKeys, currentNode, groupChunks } from './keys.js?v=5';
import { TONES, tonesFor, cleanMap, findBlock, anchorOf, splitKeys } from './map.js?v=5';
import { renderShow, CHANNEL } from './show.js?v=5';
import { settings, saveSettings } from './settings.js?v=5';
import { createRecognizer, voiceSupported } from './voice.js?v=5';

const $ = (id) => document.getElementById(id);
const root = $('prompter'), stage = $('stage'), content = $('content');
const STALE = 6000;

let script = null, slides = [];
let blocks = [], words = [], sections = [], cues = [];
let points = [], steps = [0], index = null, visibleWords = [];
let total = 0, pos = 0, shownY = null, velocity = 0, stageHeight = 0;
let nodes = [], nodeAt = -1, editing = -1, onEdit = null;
let playing = false, view = 'full', startedAt = null, lastClock = 0;
let recognizer = null, voiceAt = 0, lastHeard = 0, matchedAt = 0, ignoreBefore = 0, moved = false, stale = false;
let raf = 0, lastFrame = 0, wakeLock = null, onClose = null;
let cueAt = -1, slideNo = 0;
let item = { kind: 'blank' }, blanked = false;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;

// 요점 보기에서는 말과 화면 글이 다르므로 손·리모컨으로 넘긴다
const mode = () => (view === 'full' ? settings.mode : 'touch');
const status = (text) => { $('status').textContent = text; };
function setText(id, text) { if ($(id).textContent !== text) $(id).textContent = text; }

// ── 원고 만들기 ──
function build(doc) {
  blocks = []; words = []; sections = []; cues = []; total = 0;
  const open = (name, sec, skippable) => sections.push({ name, sec, skippable, skipped: false, start: total, end: total, chars: 0 });
  for (const el of [...doc.children]) {
    const heading = el.classList.contains('mk');
    if (heading) {
      open(plainName(el.textContent) || '이름 없음', headingSec(el), el.dataset.skip === '1');
      blocks.push({ el, heading, section: sections.length - 1, text: el.textContent, from: words.length, to: words.length });
      continue;
    }
    if (!sections.length && el.textContent.trim()) open('시작', null, false);
    const block = { el, heading, section: sections.length - 1, text: el.textContent, from: words.length, bold: false, cue: false };
    const state = { open: '', name: '' };
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
    for (const node of texts) {
      const frag = document.createDocumentFragment();
      for (const seg of splitMarks(node.textContent, state)) {
        if (seg.type === 'dir') {
          const s = document.createElement('span');
          s.className = 'dir';
          s.textContent = seg.text;
          frag.append(s);
          continue;
        }
        if (seg.type === 'cue') {
          if (seg.name === undefined) continue; // 서식으로 나뉜 앞부분
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'cue';
          const cue = parseCue(seg.name);
          chip.textContent = cue.kind === 'slide' ? `🖼 슬라이드 ${cue.n}` : `📖 ${cue.title}`;
          chip.dataset.cue = String(cues.length);
          cues.push({ ...cue, c: total });
          block.cue = true;
          frag.append(chip);
          continue;
        }
        const parent = node.parentElement;
        const bold = Boolean(parent.closest('b, strong')) || Number(parent.style.fontWeight) >= 600 || parent.style.fontWeight === 'bold';
        for (const piece of seg.text.split(/(\s+)/)) {
          if (!piece) continue;
          if (!piece.trim()) { frag.append(piece); continue; }
          const span = document.createElement('span');
          span.className = 'w';
          span.textContent = piece;
          if (bold) block.bold = true;
          words.push({ text: piece, c: total, el: span, block: blocks.length, bold });
          total += countChars(piece);
          frag.append(span);
        }
      }
      node.replaceWith(frag);
    }
    block.to = words.length;
    blocks.push(block);
  }
  if (!sections.length) open('시작', null, false);
  sections.forEach((s, i) => { s.end = sections[i + 1]?.start ?? total; s.chars = s.end - s.start; });
  const budgets = allocate(sections, targetSec(), settings.cpm);
  sections.forEach((s, i) => { s.budget = budgets[i]; });
  content.replaceChildren(...doc.childNodes);
  buildKeys();
  const custom = cleanMap(script.map);
  if (custom.length) nodes = customNodes(custom);
}

// 직접 고친 다이어그램을 지금 원고의 자리에 맞춘다
function customNodes(list) {
  const texts = blocks.map((b) => b.text);
  return list.map((n) => {
    const block = findBlock(texts, n);
    const b = blocks[block];
    const start = b?.heading ? sections[b.section].start : words[b?.from]?.c ?? total;
    return { name: n.name, keys: n.keys, tone: n.tone, block, start, section: Math.max(0, b?.section ?? 0) };
  }).sort((a, b) => a.block - b.block);
}

// 편집 창에서 쓰는 지금의 다이어그램과 문단 목록 (발표 화면이 닫혀 있을 때만 부른다)
export function mapDraft(doc, record) {
  script = record;
  build(doc);
  const copy = (n) => ({ name: n.name, keys: [...n.keys], tone: n.tone ?? null, block: n.block });
  return {
    nodes: nodes.map(copy),
    paragraphs: blocks.map((b, i) => ({ i, text: b.text.trim(), heading: b.heading })).filter((p) => p.text),
    texts: blocks.map((b) => b.text),
  };
}
const targetSec = () => (script.minutes || settings.minutes) * 60;

// 대지마다 요점 단어를 고르고, 왼쪽 다이어그램의 칸을 만든다.
// 대지를 넣지 않은 원고는 빈 줄로 나뉜 덩어리를 대신 쓴다.
function buildKeys() {
  const headed = blocks.some((b) => b.heading);
  const spoken = blocks.filter((b) => b.to > b.from);
  let chunk = 0, gap = false, gaps = false;
  for (const b of blocks) {
    if (b.to === b.from) { gap = true; continue; }
    if (gap && b !== spoken[0]) { chunk++; gaps = true; }
    gap = false;
    b.chunk = chunk;
  }
  if (!gaps) spoken.forEach((b, i) => { b.chunk = i; });
  for (const b of blocks) b.unit = headed ? b.section : b.chunk;

  const points = pickPoints(blocks.map((b) => ({ ...b, section: b.unit })));
  blocks.forEach((b, i) => { b.point = points[i]; });
  words.forEach((w) => { w.key = ''; });
  const keysOf = (list, max) => pickKeys(list.map((w) => ({
    text: w.text, bold: w.bold, block: w.block, point: !headed || blocks[w.block].point,
  })), max);
  const units = new Map();
  for (const w of words) {
    const u = blocks[w.block].unit;
    if (!units.has(u)) units.set(u, []);
    units.get(u).push(w);
  }
  const unitKeys = new Map([...units].map(([u, mine]) => [u, keysOf(mine).map((k) => { mine[k.i].key = k.label; return k.label; })]));

  if (headed) {
    nodes = sections.map((s, i) => ({
      name: s.name, start: s.start, section: i, keys: unitKeys.get(i) || [],
      block: Math.max(0, blocks.findIndex((b) => b.section === i)),
    }));
    return;
  }
  // 굵게 한 줄이나 글머리표 줄이 몇 개 있으면 그것이 칸이고, 아니면 분량으로 묶는다
  const marked = spoken.filter((b) => b.bold || BULLET.test(b.text));
  let parts;
  if (marked.length > 1 && marked.length <= 12) parts = marked.map((b) => words.slice(b.from, b.to));
  else {
    const chunks = [...units.values()];
    const group = groupChunks(chunks.map((c) => c.reduce((n, w) => n + w.text.length, 0)), 8);
    parts = [];
    chunks.forEach((c, i) => { (parts[group[i]] ||= []).push(...c); });
  }
  nodes = parts.filter(Boolean).map((mine) => {
    const keys = keysOf(mine, 3).slice(0, 3).map((k) => k.label);
    return { name: keys.join(' · ') || mine.slice(0, 3).map((w) => w.text).join(' '), start: mine[0].c, section: blocks[mine[0].block].section, keys: [], block: mine[0].block };
  });
}

// 왼쪽 다이어그램: 위에서 아래로 이어지는 흐름. 지금 칸에는 요점 단어를 가지로 보인다
function drawMap() {
  nodeAt = nodes.length ? currentNode(nodes, pos) : -1;
  const tones = tonesFor(nodes.map((n) => ({ name: n.name, tone: n.tone ?? null })));
  $('mapList').replaceChildren(...nodes.map((n, i) => {
    const li = document.createElement('li');
    const go = document.createElement('button');
    const num = document.createElement('i');
    const tone = tones[i];
    li.dataset.tone = tone;
    num.textContent = TONES[tone];
    const name = document.createElement('span');
    name.textContent = n.name;
    go.append(num, name);
    const skipped = Boolean(sections[n.section]?.skipped);
    go.onclick = () => { go.blur(); editNode(i); };
    li.className = skipped ? 'skipped' : i < nodeAt ? 'done' : i === nodeAt ? 'now' : '';
    li.append(go);
    if (i === nodeAt && n.keys.length) {
      const branch = document.createElement('ul');
      branch.append(...n.keys.map((k) => Object.assign(document.createElement('li'), { textContent: k, onclick: () => editNode(i) })));
      li.append(branch);
    }
    return li;
  }));
  $('mapList').querySelector('.now')?.scrollIntoView({ block: 'nearest' });
}
// 다이어그램의 칸을 누르면 그 자리에서 글을 고친다
function editNode(i) {
  editing = i;
  const n = nodes[i];
  const auto = tonesFor(nodes.map((x, k) => ({ name: x.name, tone: k === i ? null : x.tone ?? null })))[i];
  $('nodeName').value = n.name;
  $('nodeKeys').value = n.keys.join(', ');
  $('nodeTone').replaceChildren(
    new Option(`자동 (${TONES[auto]})`, ''),
    ...TONES.map((t, k) => new Option(t, String(k))),
  );
  $('nodeTone').value = n.tone == null ? '' : String(n.tone);
  for (const id of ['outline', 'card', 'settings', 'screenMenu']) $(id).hidden = true;
  $('nodeEdit').hidden = false;
}
function saveNode() {
  const n = nodes[editing];
  if (!n) return;
  n.name = $('nodeName').value;
  n.keys = splitKeys($('nodeKeys').value);
  n.tone = $('nodeTone').value === '' ? null : Number($('nodeTone').value);
  script.map = nodes.map((x) => ({ name: x.name, keys: x.keys, tone: x.tone ?? null, anchor: anchorOf(blocks[x.block]?.text || ''), at: x.block }));
  nodeAt = -1;
  drawMap();
  onEdit?.();
}
function goNode() {
  const n = nodes[editing];
  $('nodeEdit').hidden = true;
  if (!n) return;
  if (sections[n.section]?.skipped) { sections[n.section].skipped = false; applyView(); }
  seek(n.start);
}
function followMap() {
  if (settings.map && nodes.length && currentNode(nodes, pos) !== nodeAt) drawMap();
}

// 요점 보기·생략에 따라 보일 문단을 정한다
function applyView() {
  const only = view === 'words';
  const shown = view === 'points' ? blocks.map((b) => b.heading || b.point)
    : only ? blocks.map((b) => b.heading || b.cue || words.slice(b.from, b.to).some((w) => w.key))
    : blocks.map(() => true);
  content.classList.toggle('words', only);
  for (const w of words) {
    w.el.textContent = only && w.key ? w.key : w.text;
    w.el.hidden = only && !w.key;
  }
  blocks.forEach((b, i) => {
    b.hidden = !shown[i] || Boolean(sections[b.section]?.skipped);
    b.el.hidden = b.hidden;
  });
  visibleWords = words.filter((w) => !blocks[w.block].hidden && !w.el.hidden);
  index = buildIndex(visibleWords);
  measure();
  nodeAt = -1;
  // 안 보이는 곳에 있었다면 다음에 보이는 글로 옮긴다
  if (visibleWords.length && pos < total) {
    const here = visibleWords.find((w) => w.c + countChars(w.text) > pos);
    if (here && here.c > pos) pos = here.c;
  }
  shownY = null;
  if (settings.map) drawMap();
}

// 화면의 줄마다 (글자 위치, 세로 위치)를 기록하고 넘김 단위를 만든다
function measure() {
  points = [];
  const lines = [];
  let lastY = -Infinity;
  for (const w of visibleWords) {
    const h = w.el.offsetHeight;
    const y = w.el.offsetTop + h / 2;
    if (y > lastY + h / 2) { points.push({ c: w.c, y }); lines.push({ c: w.c, block: w.block }); lastY = y; }
  }
  if (visibleWords.length) points.push({ c: total, y: lastY + visibleWords.at(-1).el.offsetHeight });
  stageHeight = stage.clientHeight;
  const lineHeight = settings.size * settings.line;
  steps = stepList(lines, Math.max(2, Math.floor((stageHeight * 0.45) / lineHeight)));
}

function layout() {
  root.classList.toggle('withmap', settings.map);
  $('pMap').setAttribute('aria-pressed', settings.map);
  content.style.fontSize = `${settings.size}px`;
  content.style.lineHeight = settings.line;
  content.style.padding = `0 ${settings.margin}%`;
  $('guide').style.top = `${settings.guide}%`;
  measure();
  shownY = null;
}

// ── 청중 화면 ──
function send() { channel?.postMessage({ type: 'show', item: blanked ? { kind: 'blank' } : item }); }
function showItem(next) {
  item = next;
  blanked = false;
  send();
  drawPreview();
}
function slideItem(n) { return slides[n - 1] ? { kind: 'slide', n, blob: slides[n - 1].blob } : null; }
function cueItem(cue) {
  if (cue.kind === 'slide') return slideItem(cue.n);
  const card = findCard(script.cards, cue.title);
  return card ? { kind: 'card', title: card.title, body: card.body } : null;
}
function drawPreview() {
  const box = $('preview');
  const has = slides.length || cues.length;
  box.hidden = !settings.preview || !has;
  renderShow($('previewShow'), item);
  $('previewName').textContent = blanked ? '청중 화면 가림'
    : item.kind === 'slide' ? `슬라이드 ${item.n} / ${slides.length}` : item.kind === 'card' ? item.title : '빈 화면';
  box.classList.toggle('blanked', blanked);
  $('sBlank').textContent = blanked ? '다시 보이기' : '가리기';
  if (!$('big').hidden) renderShow($('bigShow'), blanked ? { kind: 'blank' } : item);
}
// 원고가 표시를 지나면 그 슬라이드·본문을 자동으로 보낸다
function followCue() {
  if (!settings.autoShow) return;
  // 손으로 넘길 때는 지금 문단 안의 표시까지 본다
  const until = mode() === 'touch' ? nextStep(steps, pos, total + 1) - 0.5 : pos + 0.5;
  const k = activeCue(cues, until);
  if (k === cueAt) return;
  cueAt = k;
  if (k < 0) return;
  const next = cueItem(cues[k]);
  if (cues[k].kind === 'slide') slideNo = cues[k].n;
  if (next) showItem(next);
  else status(cues[k].kind === 'slide' ? `슬라이드 ${cues[k].n} 그림이 없습니다` : `"${cues[k].title}" 본문이 등록되지 않았습니다`);
}
function stepSlide(d) {
  if (!slides.length) { status('올려 둔 슬라이드가 없습니다'); return; }
  slideNo = Math.max(1, Math.min(slides.length, slideNo + d));
  showItem(slideItem(slideNo));
}
function blank() { blanked = !blanked; send(); drawPreview(); status(blanked ? '청중 화면을 가렸습니다' : ''); }
if (channel) channel.onmessage = (e) => { if (e.data?.type === 'hello' && !root.hidden) { send(); status('청중 화면 연결됨'); } };

function openCard(k) {
  const cue = cues[k];
  const next = cueItem(cue);
  if (!next) { status(cue.kind === 'slide' ? `슬라이드 ${cue.n} 그림이 없습니다` : `"${cue.title}" 본문이 등록되지 않았습니다`); return; }
  if (cue.kind === 'slide') { slideNo = cue.n; showItem(next); return; }
  $('cardTitle').textContent = next.title;
  $('cardBody').textContent = next.body;
  $('cardShow').onclick = () => { showItem(next); $('card').hidden = true; };
  $('card').hidden = false;
}

// ── 시간 ──
function startClock() { startedAt ??= performance.now(); }
const elapsed = () => (startedAt === null ? 0 : (performance.now() - startedAt) / 1000);
function updateClock(now) {
  if (now - lastClock < 250) return;
  lastClock = now;
  const spent = elapsed(), goal = targetSec();
  const p = progress(sections, pos, spent, goal);
  const section = sections[p.current];
  const over = overText(p.over);
  setText('tElapsed', clock(spent));
  setText('tLeft', clock(goal - spent));
  setText('tSection', section.name);
  setText('tSectionEnd', `${clock(p.sectionEnd)}까지`);
  setText('tPace', over.text);
  $('timer').dataset.level = over.level;
  $('timer').classList.toggle('timeup', spent > goal);
  $('timer').classList.toggle('sectionup', startedAt !== null && spent > p.sectionEnd);
}

// ── 개요: 대지 이동과 생략 ──
function drawOutline() {
  let sum = 0;
  $('outlineList').replaceChildren(...sections.map((s, i) => {
    const li = document.createElement('li');
    const from = sum;
    if (!s.skipped) sum += s.budget;
    const go = document.createElement('button');
    go.className = 'go';
    const name = document.createElement('b');
    name.textContent = s.name;
    const time = document.createElement('small');
    time.textContent = s.skipped ? '생략함' : `${clock(from)} ~ ${clock(sum)} · ${clock(s.budget)}${s.skippable ? ' · 생략 가능' : ''}`;
    go.append(name, time);
    go.onclick = () => {
      if (s.skipped) { s.skipped = false; applyView(); }
      seek(s.start);
      $('outline').hidden = true;
    };
    const skip = document.createElement('button');
    skip.className = 'skip';
    skip.textContent = s.skipped ? '되살리기' : '생략';
    skip.onclick = () => {
      s.skipped = !s.skipped;
      applyView();
      lastClock = 0;
      drawOutline();
    };
    li.classList.toggle('skipped', s.skipped);
    li.classList.toggle('now', i === progress(sections, pos, 0, 0).current);
    li.classList.toggle('skippable', s.skippable);
    li.append(go, skip);
    return li;
  }));
}

// ── 넘김 ──
function render(dt) {
  let aim = pos;
  if (playing && matchedAt) aim = Math.min(total, pos + Math.min(0.6, (performance.now() - matchedAt) / 1000) * (settings.cpm / 60));
  let target = interpolate(points, aim, 'c', 'y');
  if (shownY === null) { shownY = target; velocity = 0; }
  else {
    if (playing && target < shownY && shownY - target < settings.size * settings.line * 1.5) target = shownY;
    ({ value: shownY, velocity } = smoothDamp(shownY, target, velocity, settings.smooth, dt));
  }
  content.style.transform = `translate3d(0, ${(stageHeight * settings.guide) / 100 - shownY}px, 0)`;
}

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (playing) {
    if (mode() === 'auto') {
      pos += (settings.cpm / 60) * dt;
      const skipped = sections.find((s) => s.skipped && pos >= s.start && pos < s.end);
      if (skipped) { pos = skipped.end; shownY = null; }
    }
    if (pos >= total - 0.5) { pos = total; pause(); status('끝까지 왔습니다'); }
  }
  if (playing && recognizer && !stale && now - voiceAt > STALE) {
    stale = true;
    status('🎙 대기 중 · 말해도 안 따라오면 화면을 한 번 누르세요');
  }
  followCue();
  followMap();
  updateClock(now);
  render(dt);
  raf = requestAnimationFrame(frame);
}

function startVoice() {
  stopVoice();
  recognizer = createRecognizer({
    onText: (recent) => {
      voiceAt = performance.now();
      stale = false;
      if (!playing || performance.now() < ignoreBefore) return;
      let next = matchPosition(index, recent, pos);
      if (next === null && (moved || performance.now() - lastHeard > 2500)) {
        next = relockPosition(index, recent, pos);
        if (next === null) { status('🎙 위치 찾는 중 · 기준선 근처를 이어서 읽어 주세요'); return; }
      }
      if (next === null) return;
      moved = false;
      status('🎙 듣는 중');
      if (Math.abs(next - pos) > 0.1) matchedAt = performance.now();
      pos = next;
      lastHeard = performance.now();
    },
    onState: (msg) => status(`🎙 ${msg}`),
  });
  voiceAt = performance.now();
  stale = false;
  recognizer.start();
}
function stopVoice() { recognizer?.stop(); recognizer = null; }

function setButtons() {
  const m = mode();
  $('pPlay').textContent = m === 'touch' ? '다음 ▶' : playing ? '⏸ 일시정지' : m === 'voice' ? '🎙 시작' : '▶ 시작';
  $('speedBox').hidden = m !== 'auto';
  setText('cpm', `분당 ${settings.cpm}자`);
  $('pView').value = view;
  root.classList.toggle('playing', playing);
}

function play() {
  if (playing || mode() === 'touch') return;
  if (pos >= total - 0.5) pos = 0;
  playing = true;
  startClock();
  moved = false;
  lastHeard = performance.now();
  $('settings').hidden = true;
  status('');
  setButtons();
  if (mode() === 'voice') {
    if (!voiceSupported()) status('이 브라우저는 음성 인식을 지원하지 않습니다. 터치나 리모컨으로 넘겨 주세요.');
    else {
      startVoice();
      // 아이패드 홈 화면 앱은 음성 인식이 안 될 수 있다
      if (navigator.standalone) status('🎙 따라오지 않으면 Safari에서 열거나 넘김 방식을 바꿔 주세요');
    }
  }
}
function pause() {
  playing = false;
  matchedAt = 0;
  stopVoice();
  status('');
  setButtons();
}
const toggle = () => (mode() === 'touch' ? next() : playing ? pause() : play());

// 손으로 옮기면 그 위치부터 다시 따라간다
function seek(c) {
  pos = Math.max(0, Math.min(total, c));
  lastHeard = performance.now();
  matchedAt = 0;
  ignoreBefore = performance.now() + 300;
  moved = true;
  lastClock = 0;
  // 마이크를 다시 켜면 아이패드에서 인식이 멈출 수 있어, 켠 채로 이전 말만 버린다
  recognizer?.skip();
}
function next() { startClock(); seek(nextStep(steps, pos, total)); }
function prev() { seek(prevStep(steps, pos)); }

function speed(d) {
  settings.cpm = Math.max(80, Math.min(700, settings.cpm + d));
  saveSettings();
  setButtons();
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
}

// doc: 정리된 원고 요소, record: 원고 정보, images: 슬라이드 [{blob}]
export function openPrompter(doc, record, images, closed, edited) {
  script = record;
  onEdit = edited;
  slides = images;
  onClose = closed;
  root.hidden = false;
  $('home').inert = true;
  view = settings.view;
  playing = false;
  startedAt = null;
  lastClock = 0;
  pos = 0;
  cueAt = -1;
  slideNo = 0;
  item = { kind: 'blank' };
  blanked = false;
  for (const id of ['nodeEdit', 'card', 'outline', 'settings', 'screenMenu', 'big']) $(id).hidden = true;
  status(view === 'full' ? '' : '요점 보기 · 화면 터치나 리모컨으로 넘깁니다');
  build(doc);
  $('pMode').value = settings.mode;
  layout();
  applyView();
  drawPreview();
  send();
  setButtons();
  document.fonts.ready.then(() => { if (!root.hidden) layout(); });
  lastFrame = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
  keepAwake();
}

function close() {
  pause();
  cancelAnimationFrame(raf);
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  item = { kind: 'blank' };
  send();
  root.hidden = true;
  $('home').inert = false;
  onClose?.();
}

// ── 조작 ──
$('pClose').onclick = close;
$('pPlay').onclick = toggle;
$('pPrev').onclick = prev;
$('pNext').onclick = next;
$('slower').onclick = () => speed(-10);
$('faster').onclick = () => speed(10);
$('pMode').onchange = (e) => {
  pause();
  settings.mode = e.target.value;
  view = settings.view = 'full';
  saveSettings();
  applyView();
  setButtons();
  e.target.blur();
};
$('pView').onchange = (e) => {
  const chosen = e.target.value; // pause()가 선택 칸을 되돌리기 전에 읽는다
  pause();
  view = settings.view = chosen;
  saveSettings();
  applyView();
  setButtons();
  status(view === 'full' ? '' : '요점 보기 · 화면 터치나 리모컨으로 넘깁니다');
  e.target.blur();
};
$('pMap').onclick = () => {
  settings.map = !settings.map;
  saveSettings();
  layout();
  nodeAt = -1;
  if (settings.map) drawMap();
};
$('pOutline').onclick = () => { drawOutline(); $('outline').hidden = !$('outline').hidden; };
$('nodeName').oninput = saveNode;
$('nodeKeys').oninput = saveNode;
$('nodeTone').onchange = (e) => { saveNode(); e.target.blur(); };
$('nodeGo').onclick = goNode;
$('nodeClose').onclick = () => { $('nodeEdit').hidden = true; document.activeElement?.blur(); };
$('outlineClose').onclick = () => { $('outline').hidden = true; };
$('cardClose').onclick = () => { $('card').hidden = true; };
$('tReset').onclick = () => { startedAt = playing ? performance.now() : null; lastClock = 0; };
$('setBtn').onclick = () => { $('screenMenu').hidden = true; $('settings').hidden = !$('settings').hidden; };
$('pScreen').onclick = () => { $('settings').hidden = true; $('screenMenu').hidden = !$('screenMenu').hidden; };
$('sOpen').onclick = () => {
  if (!window.open('audience.html', 'gangdan-audience')) status('새 창이 막혔습니다. Safari 설정에서 팝업을 허용해 주세요');
};
$('sBig').onclick = () => { $('big').hidden = false; $('screenMenu').hidden = true; renderShow($('bigShow'), blanked ? { kind: 'blank' } : item); };
$('big').onclick = () => { $('big').hidden = true; };
$('sBlank').onclick = blank;
$('sPrev').onclick = () => stepSlide(-1);
$('sNext').onclick = () => stepSlide(1);
for (const input of document.querySelectorAll('[data-set]')) {
  const key = input.dataset.set;
  const check = input.type === 'checkbox';
  if (check) input.checked = settings[key]; else input.value = settings[key];
  input.oninput = () => {
    settings[key] = check ? input.checked : Number(input.value);
    saveSettings();
    if (!root.hidden) { layout(); drawPreview(); }
  };
  input.onchange = () => input.blur(); // 페달·리모컨 조작이 계속 되도록
}

// 화면 누르기와 밀기
let drag = null;
stage.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, from: interpolate(points, pos, 'c', 'y'), moved: false, cue: e.target.closest('.cue')?.dataset.cue };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(dy) < 8) return;
  drag.moved = true;
  pos = Math.max(0, Math.min(total, interpolate(points, drag.from - dy, 'y', 'c')));
  shownY = null;
  ignoreBefore = Infinity;
});
stage.addEventListener('pointerup', () => {
  const d = drag;
  drag = null;
  if (!d) return;
  if (d.moved) seek(pos);
  else if (d.cue !== undefined) openCard(Number(d.cue));
  else if (mode() === 'touch') (d.x - stage.offsetLeft < stage.clientWidth * 0.25 ? prev : next)();
  else if (playing && recognizer && performance.now() - voiceAt > STALE) { pause(); play(); } // 인식이 멈춘 듯하면 다시 연결
  else { toggle(); if (!playing) status('일시정지 · 화면을 누르면 이어집니다'); }
});
stage.addEventListener('pointercancel', () => { if (drag?.moved) seek(pos); drag = null; });
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  seek(interpolate(points, interpolate(points, pos, 'c', 'y') + e.deltaY, 'y', 'c'));
}, { passive: false });

// 블루투스 리모컨·페달·키보드
document.addEventListener('keydown', (e) => {
  if (root.hidden || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const action = keyAction(e.key, mode());
  if (!action) return;
  e.preventDefault();
  document.activeElement?.blur();
  if (e.repeat && action !== 'next' && action !== 'prev') return;
  if (action === 'escape') {
    const panel = ['big', 'nodeEdit', 'card', 'outline', 'screenMenu', 'settings'].find((id) => !$(id).hidden);
    if (panel) $(panel).hidden = true; else close();
  } else ({ next, prev, toggle, blank })[action]();
});

addEventListener('resize', () => { if (!root.hidden) { layout(); drawPreview(); } });
// 다른 앱에 다녀오면 마이크를 끄고, 돌아오면 화면 꺼짐만 다시 막는다 (시간은 계속 흐른다)
document.addEventListener('visibilitychange', () => {
  if (root.hidden) return;
  if (document.hidden) pause(); else keepAwake();
});
