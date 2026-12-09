// 청중에게 보이는 화면 그리기. item: {kind:'blank'} | {kind:'slide', blob} | {kind:'card', title, body}
export const CHANNEL = 'gangdan-show';
const urls = new WeakMap();

export function renderShow(box, item) {
  const old = urls.get(box);
  if (old) URL.revokeObjectURL(old);
  urls.delete(box);
  box.replaceChildren();
  if (item?.kind === 'slide' && item.blob) {
    const img = new Image();
    const url = URL.createObjectURL(item.blob);
    urls.set(box, url);
    img.alt = '슬라이드';
    img.src = url;
    box.append(img);
  } else if (item?.kind === 'card') {
    const wrap = document.createElement('div');
    wrap.className = 'showcard';
    const title = document.createElement('h1');
    title.textContent = item.title;
    const body = document.createElement('div');
    body.textContent = item.body;
    wrap.append(title, body);
    box.append(wrap);
    fit(box, wrap);
  }
}

// 긴 본문도 한 화면에 들어가게 글자를 줄인다
function fit(box, wrap) {
  const smallest = Math.max(4, box.clientWidth / 60); // 작은 미리보기에서도 같은 비율
  let size = Math.max(smallest, box.clientWidth / 18);
  wrap.style.fontSize = `${size}px`;
  while (size > smallest && wrap.scrollHeight > box.clientHeight) wrap.style.fontSize = `${(size -= 1)}px`;
}
