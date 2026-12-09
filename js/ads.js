// 광고 구역. 내용은 ads.json 파일에서 읽는다. 외부 광고 회사의 코드는 넣지 않는다.

const safeUrl = (u) => typeof u === 'string' && /^https:\/\//i.test(u.trim());
const safeImage = (u) => typeof u === 'string' && (safeUrl(u) || /^[\w가-힣 ./-]+\.(png|jpe?g|gif|webp)$/i.test(u) && !u.startsWith('/') && !u.includes('..'));

// 보여 줄 수 있는 광고만 남긴다. 기간(from·until, "2026-12-31")이 지난 것은 뺀다
export function usableAds(data, today) {
  return (Array.isArray(data?.ads) ? data.ads : [])
    .filter((a) => a && (a.title || safeImage(a.image)))
    .filter((a) => (!a.from || a.from <= today) && (!a.until || today <= a.until))
    .map((a) => ({
      title: String(a.title || ''),
      text: String(a.text || ''),
      image: safeImage(a.image) ? a.image : '',
      link: safeUrl(a.link) ? a.link.trim() : '',
    }));
}

function draw(box, ad) {
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = '광고';
  const body = document.createElement(ad.link ? 'a' : 'div');
  body.className = 'ad';
  if (ad.link) { body.href = ad.link; body.target = '_blank'; body.rel = 'noopener sponsored'; }
  if (ad.image) {
    const img = new Image();
    img.alt = ad.title;
    img.onerror = () => img.remove(); // 오프라인에서 그림이 없으면 글만 보인다
    img.src = ad.image;
    body.append(img);
  }
  for (const [tag, cls, value] of [['b', '', ad.title], ['span', 'text', ad.text]]) {
    if (!value) continue;
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = value;
    body.append(el);
  }
  box.replaceChildren(label, body);
  box.hidden = false;
}

export async function initAds(box) {
  try {
    const res = await fetch('ads.json');
    if (!res.ok) return;
    const now = new Date();
    const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const ads = usableAds(await res.json(), today);
    if (!ads.length) return;
    let k = 0;
    draw(box, ads[0]);
    if (ads.length > 1) setInterval(() => draw(box, ads[(k = (k + 1) % ads.length)]), 12000);
  } catch { /* 광고를 읽지 못해도 앱은 그대로 쓴다 */ }
}
