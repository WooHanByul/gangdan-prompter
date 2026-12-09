// 청중 화면: 같은 기기의 발표 화면이 보내는 것만 보여 준다
import { renderShow, CHANNEL } from './show.js?v=1';

const box = document.getElementById('show');
const hint = document.getElementById('hint');
let item = null;
const channel = new BroadcastChannel(CHANNEL);
channel.onmessage = (e) => {
  if (e.data?.type !== 'show') return;
  item = e.data.item;
  hint.hidden = true;
  renderShow(box, item);
};
channel.postMessage({ type: 'hello' });
addEventListener('resize', () => renderShow(box, item));
addEventListener('click', () => { document.documentElement.requestFullscreen?.().catch(() => {}); });
