// 원고 목록과 편집 화면
import * as db from './db.js?v=5';
import { sanitize, toElement, spokenText, textToHtml } from './doc.js?v=5';
import { countChars, formatTime } from './core.js?v=5';
import { fileText, googleDocExport } from './filetext.js?v=5';
import { settings, saveSettings } from './settings.js?v=5';
import { openPrompter } from './prompter.js?v=5';
import { initLibrary } from './library.js?v=5';
import { initAds } from './ads.js?v=5';
import { cleanMap } from './map.js?v=5';

const $ = (id) => document.getElementById(id);
const editor = $('editor');
let scripts = [];
let current = null;
let saveTimer = null;
let savedRange = null;

const SAMPLE = {
  title: '연습용 설교 (지우셔도 됩니다)',
  minutes: 5,
  cards: [{ title: '요 3:16', body: '여기에 성경 본문을 붙여 넣습니다. 원고의 📖 표시를 누르면 크게 펼쳐지고, 청중 화면에도 보일 수 있습니다.' }],
  html: '<h2 class="mk" data-sec="60">서론</h2><div>안녕하세요. 이 원고는 연습용입니다. 아래의 시작 단추를 누르고 천천히 읽어 보세요.</div><div><b>말하는 위치를 따라 원고가 올라갑니다.</b></div><div>[회중을 보며 잠시 멈춤]</div><h2 class="mk">본문 읽기</h2><div>{요 3:16}</div><div>오늘 본문을 함께 읽겠습니다. 넘김 방식을 화면 터치로 바꾸면 누를 때마다 다음 단락으로 갑니다.</div><h2 class="mk" data-skip="1">예화</h2><div>이 대지는 시간이 모자라면 개요에서 생략할 수 있습니다.</div><h2 class="mk" data-sec="60">결론</h2><div><b>- 첫째, 남은 시간을 확인합니다.</b></div><div><b>- 둘째, 요점만 보기로 바꿔 봅니다.</b></div><div>함께 기도하겠습니다.</div>',
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// ── 저장 ──
function changed() {
  if (!current) return;
  $('saved').textContent = '저장 중…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 600);
  refreshStats();
}
async function save() {
  if (!current || saveTimer === null) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  current.title = $('title').value.trim() || '제목 없음';
  current.minutes = Math.max(1, Math.min(600, Number($('minutes').value) || settings.minutes));
  current.html = sanitize(editor.innerHTML);
  current.updated = Date.now();
  try {
    await db.put('scripts', current);
    $('saved').textContent = '저장됨';
  } catch (e) {
    $('saved').textContent = `저장 실패: ${e?.message || e} (백업 저장을 눌러 주세요)`;
  }
  renderList();
}

function refreshStats() {
  const chars = countChars(spokenText(toElement(editor.innerHTML)));
  $('stats').textContent = `${chars.toLocaleString()}자 · 읽으면 약 ${formatTime((chars / settings.cpm) * 60)}`;
}

// ── 목록 ──
function renderList() {
  const q = $('listFind').value.trim().toLowerCase();
  const shown = [...scripts].sort((a, b) => b.updated - a.updated).filter((s) => !q || s.title.toLowerCase().includes(q));
  $('list').replaceChildren(...shown.map((s) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = s === current ? 't on' : 't';
    const name = document.createElement('span');
    name.className = 'nm';
    name.textContent = s.title;
    const date = document.createElement('small');
    date.textContent = `${new Date(s.updated).toLocaleDateString('ko-KR')} · ${s.minutes || settings.minutes}분`;
    b.append(name, date);
    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '삭제';
    del.hidden = true;
    del.setAttribute('aria-label', `${s.title} 삭제`);
    del.onclick = () => removeScript(s);
    swipeable(b, del, () => open(s));
    li.append(del, b);
    return li;
  }));
}

// 왼쪽으로 밀면 "삭제" 단추가 나온다. 실수로 지워지지 않도록 그 단추를 눌러야 지운다
const SWIPE = 84;
let closeSwiped = null;
function swipeable(item, del, tap) {
  let from = null, x = 0, opened = false, dragged = false;
  const place = (to) => {
    x = to;
    item.style.transform = to ? `translateX(${to}px)` : '';
    del.hidden = !to;
  };
  const close = () => { opened = false; place(0); };
  item.onpointerdown = (e) => {
    if (closeSwiped && closeSwiped !== close) closeSwiped();
    from = { x: e.clientX, y: e.clientY, base: opened ? -SWIPE : 0 };
    dragged = false;
  };
  item.onpointermove = (e) => {
    if (!from) return;
    const dx = e.clientX - from.x;
    if (!dragged) {
      if (Math.abs(dx) < 10) return;
      if (Math.abs(e.clientY - from.y) > Math.abs(dx)) { from = null; return; } // 위아래 넘기기
      dragged = true;
      item.setPointerCapture(e.pointerId);
    }
    place(Math.max(-SWIPE, Math.min(0, from.base + dx)));
  };
  const end = () => {
    if (from && dragged) {
      opened = x < -SWIPE / 2;
      place(opened ? -SWIPE : 0);
      closeSwiped = close;
    }
    from = null;
  };
  item.onpointerup = end;
  item.onpointercancel = end;
  item.onclick = () => {
    if (dragged) { dragged = false; return; }
    if (opened) { close(); return; }
    tap();
  };
}

async function removeScript(script) {
  if (script === current) { clearTimeout(saveTimer); saveTimer = null; }
  await db.remove('scripts', script.id);
  await db.remove('slides', script.id);
  scripts = scripts.filter((s) => s !== script);
  if (script !== current) { renderList(); return; }
  current = null;
  if (scripts.length) await open([...scripts].sort((a, b) => b.updated - a.updated)[0]);
  else await create({});
}

async function open(script) {
  await save();
  current = script;
  savedRange = null;
  $('title').value = script.title;
  $('minutes').value = script.minutes || settings.minutes;
  editor.innerHTML = sanitize(script.html);
  $('saved').textContent = '';
  resetDelete();
  refreshStats();
  renderList();
  try { localStorage.setItem('gangdan-last', script.id); } catch { /* 다음에 처음 원고 */ }
}

async function create(data) {
  const script = { id: newId(), title: '새 원고', html: '<div><br></div>', cards: [], minutes: settings.minutes, updated: Date.now(), ...data };
  await db.put('scripts', script);
  scripts.push(script);
  await open(script);
  return script;
}

// ── 편집 ──
document.addEventListener('selectionchange', () => {
  const sel = getSelection();
  if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
});
function restore() {
  editor.focus();
  const sel = getSelection();
  sel.removeAllRanges();
  if (savedRange && editor.contains(savedRange.startContainer)) sel.addRange(savedRange);
  else { sel.selectAllChildren(editor); sel.collapseToEnd(); }
}
function insert(text) {
  restore();
  document.execCommand('insertText', false, text);
  changed();
}
for (const b of document.querySelectorAll('#toolbar [data-cmd], #toolbar [data-color]')) {
  b.onpointerdown = (e) => e.preventDefault(); // 선택이 풀리지 않게
  b.onclick = () => {
    restore();
    if (b.dataset.color) document.execCommand('foreColor', false, b.dataset.color);
    else document.execCommand(b.dataset.cmd);
    changed();
  };
}
// 커서가 있는 문단 앞에, 문단 끝에 있으면 그 뒤에 대지를 넣는다
$('markBtn').onclick = () => { $('markName').value = ''; $('markDlg').showModal(); $('markName').focus(); };
$('markForm').onsubmit = (e) => {
  e.preventDefault();
  const name = $('markName').value.trim();
  if (!name) return;
  $('markDlg').close();
  const h = document.createElement('h2');
  h.className = 'mk';
  h.textContent = name;
  let at = savedRange && editor.contains(savedRange.startContainer) ? savedRange.startContainer : null;
  while (at && at.parentNode !== editor && at !== editor) at = at.parentNode;
  if (!at || at === editor) editor.append(h);
  else {
    const rest = savedRange.cloneRange();
    rest.setEndAfter(at);
    if (at.textContent.trim() && !rest.toString().trim()) at.after(h); else at.before(h);
  }
  if (!h.nextElementSibling) { const line = document.createElement('div'); line.append(document.createElement('br')); h.after(line); }
  changed();
};

editor.addEventListener('input', changed);
// 다른 곳에서 붙여 넣은 글의 서식(흰 바탕 등)은 버린다
editor.addEventListener('paste', (e) => {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
$('title').oninput = changed;
$('minutes').oninput = changed;
$('listFind').oninput = renderList;

// ── 시작 ──
$('startBtn').onclick = async () => {
  if (!current) return;
  await save();
  const doc = toElement(current.html);
  if (!countChars(spokenText(doc))) { $('saved').textContent = '읽을 글이 없습니다.'; return; }
  const images = (await db.get('slides', current.id).catch(() => null))?.files || [];
  openPrompter(doc, current, images, () => {}, changed);
};

// ── 파일 ──
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name.replace(/[\\/:*?"<>|]/g, '_');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const dataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
$('backupBtn').onclick = async () => {
  await save();
  const out = [];
  for (const s of scripts) {
    const files = (await db.get('slides', s.id))?.files || [];
    out.push({ ...s, slides: await Promise.all(files.map(async (f) => ({ name: f.name, data: await dataUrl(f.blob) }))) });
  }
  download(`강단프롬프터-백업-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'gangdan', scripts: out }), 'application/json');
};
$('txtBtn').onclick = () => {
  if (current) download(`${$('title').value || '원고'}.txt`, spokenText(toElement(editor.innerHTML)), 'text/plain');
};
$('importBtn').onclick = () => { $('gdocLink').value = ''; gdocLink(); $('importDlg').showModal(); };
$('pickBtn').onclick = () => { $('importDlg').close(); $('importFile').click(); };
// 구글 문서는 파일이 아니라서, 링크로 Word 파일을 내려받은 뒤 고른다 (로그인은 구글 화면에서)
function gdocLink() {
  const typed = $('gdocLink').value.trim();
  const url = googleDocExport(typed);
  if (url) $('gdocGet').href = url; else $('gdocGet').removeAttribute('href');
  $('gdocGet').classList.toggle('ready', Boolean(url));
  $('gdocLink').setCustomValidity(typed && !url ? 'Google 문서 링크가 아닙니다.' : '');
  $('gdocBad').hidden = !typed || Boolean(url);
}
$('gdocLink').oninput = gdocLink;
$('importFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (/\.json$/i.test(file.name)) {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.scripts) || !data.scripts.length) throw new Error('백업 파일이 아닙니다.');
      for (const s of data.scripts) {
        const script = await create({
          title: String(s.title || '제목 없음'),
          html: sanitize(String(s.html || '')),
          cards: (s.cards || []).map((c) => ({ title: String(c.title), body: String(c.body) })),
          minutes: Number(s.minutes) || settings.minutes,
          map: cleanMap(s.map),
        });
        const images = (s.slides || []).filter((f) => String(f.data).startsWith('data:image/'));
        if (images.length) {
          const files = await Promise.all(images.map(async (f) => ({ name: String(f.name), blob: await (await fetch(f.data)).blob() })));
          await db.put('slides', { scriptId: script.id, files });
        }
      }
      $('saved').textContent = `${data.scripts.length}개를 불러왔습니다.`;
    } else {
      const { title, text } = await fileText(file);
      await create({ title, html: textToHtml(text) });
      $('saved').textContent = '불러왔습니다.';
    }
  } catch (err) {
    $('saved').textContent = `불러오지 못했습니다: ${err.message}`;
  }
};
$('newBtn').onclick = () => create({});
$('installBtn').onclick = () => $('installDlg').showModal();
initAds($('ads'));

let sureDelete = false;
function resetDelete() { sureDelete = false; $('delBtn').textContent = '원고 삭제'; }
$('delBtn').onclick = async () => {
  if (!current) return;
  if (!sureDelete) { sureDelete = true; $('delBtn').textContent = '한 번 더 누르면 삭제'; setTimeout(resetDelete, 4000); return; }
  await removeScript(current);
};

for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

initLibrary({ current: () => current, editor, insert, changed });

(async () => {
  try {
    scripts = await db.all('scripts');
  } catch (e) {
    $('saved').textContent = `저장소를 열 수 없습니다: ${e?.message || e} (개인정보 보호 모드를 끄고 다시 열어 주세요)`;
    return;
  }
  document.execCommand('defaultParagraphSeparator', false, 'div');
  if (!scripts.length) await create(SAMPLE);
  else {
    let last = null;
    try { last = localStorage.getItem('gangdan-last'); } catch { /* 최근 원고 */ }
    await open(scripts.find((s) => s.id === last) || [...scripts].sort((a, b) => b.updated - a.updated)[0]);
  }
  navigator.storage?.persist?.().catch(() => {});
  saveSettings();
  navigator.serviceWorker?.register('sw.js?v=5').catch(() => {});
})();
