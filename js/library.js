// 원고 편집 중에 여는 창: 대지·시간, 다이어그램, 성경 본문, 슬라이드
import * as db from './db.js?v=5';
import { headingSec, spokenText, toElement } from './doc.js?v=5';
import { findCard } from './cue.js?v=5';
import { allocate, clock, plainName } from './timing.js?v=5';
import { countChars } from './core.js?v=5';
import { mapDraft } from './prompter.js?v=5';
import { TONES, tonesFor, anchorOf, splitKeys } from './map.js?v=5';
import { settings } from './settings.js?v=5';

const $ = (id) => document.getElementById(id);

// ctx: { current(), editor, insert(text), changed() }
export function initLibrary(ctx) {
  // ── 대지·시간 ──
  const headings = () => [...ctx.editor.querySelectorAll('h2.mk')];
  function sectionChars(h) {
    const box = document.createElement('div');
    for (let n = h.nextElementSibling; n && !n.matches('h2.mk'); n = n.nextElementSibling) box.append(n.cloneNode(true));
    return countChars(spokenText(box));
  }
  function sumText() {
    const goal = (ctx.current().minutes || settings.minutes) * 60;
    const list = headings().map((h) => ({ sec: headingSec(h), chars: sectionChars(h) }));
    const budgets = allocate(list, goal, settings.cpm);
    [...$('timeList').querySelectorAll('.auto')].forEach((el, i) => { el.textContent = list[i].sec === null ? `자동 ${clock(budgets[i])}` : ''; });
    const sum = budgets.reduce((a, b) => a + b, 0);
    $('timeSum').textContent = list.length
      ? `대지 시간 합 ${clock(sum)} / 목표 ${clock(goal)}${sum > goal + 1 ? ' · 목표를 넘습니다' : ''}`
      : '대지가 없습니다. 원고에서 "＋ 대지"를 눌러 서론·본론·결론을 나누세요.';
  }
  function drawTimes() {
    $('timeList').replaceChildren(...headings().map((h) => {
      const li = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = plainName(h.textContent) || '이름 없음';
      const min = document.createElement('input');
      min.type = 'number';
      min.inputMode = 'decimal';
      min.min = '0';
      min.step = '0.5';
      min.placeholder = '자동';
      min.setAttribute('aria-label', `${name.textContent} 시간(분)`);
      const sec = headingSec(h);
      min.value = sec === null ? '' : String(Math.round(sec / 6) / 10);
      min.oninput = () => {
        h.textContent = plainName(h.textContent); // 이름에 적은 "(3분)"은 이 칸의 값으로 바꾼다
        if (min.value === '' || !(Number(min.value) >= 0)) delete h.dataset.sec;
        else h.dataset.sec = String(Math.round(Number(min.value) * 60));
        sumText();
        ctx.changed();
      };
      const label = document.createElement('label');
      label.className = 'chk';
      const skip = document.createElement('input');
      skip.type = 'checkbox';
      skip.checked = h.dataset.skip === '1';
      skip.onchange = () => {
        if (skip.checked) h.dataset.skip = '1'; else delete h.dataset.skip;
        ctx.changed();
      };
      label.append(skip, '시간이 모자라면 생략 가능');
      const auto = document.createElement('span');
      auto.className = 'auto dim';
      li.append(name, min, '분', auto, label);
      return li;
    }));
    sumText();
  }
  $('timeBtn').onclick = () => { drawTimes(); $('timeDlg').showModal(); };

  // ── 요점 다이어그램 ──
  let draft = null, resetSure = false;
  function loadMap() {
    draft = mapDraft(toElement(ctx.editor.innerHTML), ctx.current());
    drawMapRows();
  }
  function saveMap() {
    ctx.current().map = draft.nodes.map((n) => ({
      name: n.name, keys: n.keys, tone: n.tone, anchor: anchorOf(draft.texts[n.block] || ''), at: n.block,
    }));
    ctx.changed();
    mapState();
  }
  function mapState() {
    resetSure = false;
    $('mapReset').textContent = '자동으로 되돌리기';
    $('mapReset').disabled = !ctx.current().map?.length;
    $('mapState').textContent = ctx.current().map?.length ? '직접 고친 다이어그램을 쓰고 있습니다.' : '자동으로 만든 다이어그램입니다. 고치면 이 내용으로 저장됩니다.';
  }
  // 색 띠와 "자동 (…)" 글자를 지금 제목·순서에 맞춘다
  function paintMapRows() {
    const tones = tonesFor(draft.nodes);
    [...$('mapRows').children].forEach((li, i) => {
      li.dataset.tone = tones[i];
      const auto = tonesFor(draft.nodes.map((n, k) => (k === i ? { ...n, tone: null } : n)))[i];
      li.querySelector('select option').textContent = `자동 (${TONES[auto]})`;
    });
  }
  function drawMapRows() {
    const make = (tag, props) => Object.assign(document.createElement(tag), props);
    $('mapRows').replaceChildren(...draft.nodes.map((n, i) => {
      const li = make('li', {});
      const tone = make('select', { ariaLabel: '색' });
      tone.append(
        make('option', { value: '' }),
        ...TONES.map((t, k) => make('option', { value: String(k), textContent: t })),
      );
      tone.value = n.tone === null ? '' : String(n.tone);
      tone.onchange = () => { n.tone = tone.value === '' ? null : Number(tone.value); paintMapRows(); saveMap(); };
      const name = make('input', { className: 'grow', value: n.name, maxLength: 60, placeholder: '칸 제목', ariaLabel: '칸 제목' });
      name.oninput = () => { n.name = name.value; paintMapRows(); saveMap(); };
      const del = make('button', { className: 'danger', textContent: '삭제', disabled: draft.nodes.length < 2 });
      del.onclick = () => { draft.nodes.splice(i, 1); saveMap(); drawMapRows(); };
      const keys = make('input', { className: 'full', value: n.keys.join(', '), placeholder: '핵심 낱말 (쉼표로 구분)', ariaLabel: '핵심 낱말' });
      keys.oninput = () => { n.keys = splitKeys(keys.value); saveMap(); };
      const from = make('select', { className: 'grow', ariaLabel: '시작 문단' });
      from.append(...draft.paragraphs.map((p) => make('option', {
        value: String(p.i), textContent: `${p.heading ? '[대지] ' : ''}${p.text.slice(0, 34)}`,
      })));
      from.value = String(n.block);
      from.onchange = () => {
        n.block = Number(from.value);
        draft.nodes.sort((a, b) => a.block - b.block);
        saveMap();
        drawMapRows();
      };
      const where = make('label', { className: 'chk full' });
      where.append('시작 문단', from);
      li.append(tone, name, del, keys, where);
      return li;
    }));
    paintMapRows();
  }
  $('mapBtn').onclick = () => {
    loadMap();
    mapState();
    $('mapDlg').showModal();
  };
  $('mapAdd').onclick = () => {
    if (!draft.paragraphs.length) return;
    const last = draft.nodes.at(-1)?.block ?? -1;
    const block = (draft.paragraphs.find((p) => p.i > last) || draft.paragraphs.at(-1)).i;
    draft.nodes.push({ name: '새 칸', keys: [], tone: null, block });
    saveMap();
    drawMapRows();
    $('mapRows').lastElementChild.scrollIntoView({ block: 'nearest' });
  };
  $('mapReset').onclick = () => {
    if (!resetSure) { resetSure = true; $('mapReset').textContent = '한 번 더 누르면 고친 내용을 지웁니다'; return; }
    delete ctx.current().map;
    ctx.changed();
    loadMap();
    mapState();
  };

  // ── 성경 본문 ──
  let editing = null;
  function clearCard() {
    editing = null;
    $('cardRef').value = '';
    $('cardText').value = '';
    $('cardSave').textContent = '저장하고 원고에 넣기';
  }
  function drawCards() {
    const cards = ctx.current().cards || [];
    $('cardList').replaceChildren(...cards.map((card) => {
      const li = document.createElement('li');
      const title = document.createElement('b');
      title.textContent = card.title;
      const body = document.createElement('span');
      body.className = 'dim clip';
      body.textContent = card.body;
      const row = document.createElement('div');
      row.className = 'row';
      const button = (text, act) => {
        const b = document.createElement('button');
        b.textContent = text;
        b.onclick = act;
        row.append(b);
        return b;
      };
      button('원고에 넣기', () => { $('cardsDlg').close(); ctx.insert(`{${card.title}}`); });
      button('고치기', () => {
        editing = card;
        $('cardRef').value = card.title;
        $('cardText').value = card.body;
        $('cardSave').textContent = '고친 내용 저장';
        $('cardRef').focus();
      });
      let sure = false;
      const del = button('삭제', () => {
        if (!sure) { sure = true; del.textContent = '한 번 더 누르면 삭제'; return; }
        ctx.current().cards = cards.filter((c) => c !== card);
        ctx.changed();
        drawCards();
      });
      del.className = 'danger';
      li.append(title, body, row);
      return li;
    }));
  }
  $('verseBtn').onclick = () => { clearCard(); $('cardStatus').textContent = ''; drawCards(); $('cardsDlg').showModal(); };
  $('cardSave').onclick = () => {
    const title = $('cardRef').value.replace(/[{}[\]]/g, '').trim();
    const body = $('cardText').value.trim();
    if (!title || !body) { $('cardStatus').textContent = '제목(예: 요 3:16)과 본문을 모두 넣어 주세요.'; return; }
    if (/^(슬라이드|slide)\s*\d+$/i.test(title)) { $('cardStatus').textContent = '"슬라이드 번호" 모양의 제목은 슬라이드 표시로 쓰입니다. 다른 제목을 써 주세요.'; return; }
    const script = ctx.current();
    script.cards ||= [];
    const same = findCard(script.cards, title);
    if (editing) {
      if (same && same !== editing) { $('cardStatus').textContent = '같은 제목의 본문이 있습니다.'; return; }
      const renamed = editing.title !== title;
      editing.title = title;
      editing.body = body;
      ctx.changed();
      $('cardStatus').textContent = renamed ? '저장했습니다. 원고의 {표시}도 새 제목으로 고쳐 주세요.' : '저장했습니다.';
      clearCard();
      drawCards();
      return;
    }
    if (same) { same.title = title; same.body = body; } else script.cards.push({ title, body });
    ctx.changed();
    $('cardsDlg').close();
    ctx.insert(`{${title}}`);
  };

  // ── 슬라이드 (그림 파일) ──
  let urls = [];
  const filesOf = async () => (await db.get('slides', ctx.current().id))?.files || [];
  async function drawSlides() {
    const files = await filesOf();
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = files.map((f) => URL.createObjectURL(f.blob));
    $('slideCount').textContent = files.length ? `${files.length}장 · 그림 아래 단추를 누르면 원고의 커서 자리에 표시가 들어갑니다.` : '아직 올린 슬라이드가 없습니다.';
    $('slideList').replaceChildren(...files.map((f, i) => {
      const li = document.createElement('li');
      const img = new Image();
      img.src = urls[i];
      img.alt = f.name;
      const put = document.createElement('button');
      put.textContent = `${i + 1}번 넣기`;
      put.onclick = () => { $('slidesDlg').close(); ctx.insert(`{슬라이드 ${i + 1}}`); };
      li.append(img, put);
      return li;
    }));
  }
  let sure = false;
  const resetClear = () => { sure = false; $('slideClear').textContent = '모두 지우기'; };
  $('slideBtn').onclick = async () => { resetClear(); $('slideStatus').textContent = ''; await drawSlides(); $('slidesDlg').showModal(); };
  $('slideAdd').onclick = () => $('slideFile').click();
  $('slideFile').onchange = async (e) => {
    const picked = [...e.target.files].filter((f) => f.type.startsWith('image/'))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
    e.target.value = '';
    if (!picked.length) { $('slideStatus').textContent = '그림 파일(PNG, JPG)만 올릴 수 있습니다.'; return; }
    try {
      const files = [...await filesOf(), ...picked.map((f) => ({ name: f.name, blob: f }))];
      await db.put('slides', { scriptId: ctx.current().id, files });
      $('slideStatus').textContent = `${picked.length}장을 올렸습니다.`;
    } catch (err) {
      $('slideStatus').textContent = `저장하지 못했습니다: ${err?.message || err}`;
    }
    await drawSlides();
  };
  $('slideClear').onclick = async () => {
    if (!sure) { sure = true; $('slideClear').textContent = '한 번 더 누르면 모두 지웁니다'; return; }
    await db.remove('slides', ctx.current().id);
    resetClear();
    await drawSlides();
  };
}
