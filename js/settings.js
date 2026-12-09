const DEFAULTS = { mode: 'voice', cpm: 280, size: 52, line: 1.5, margin: 6, guide: 28, smooth: 0.5, minutes: 30, autoShow: true, preview: true, view: 'full', map: true };

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('gangdan-settings') || '{}') }; }
  catch { return { ...DEFAULTS }; }
}
export const settings = load();
export function saveSettings() {
  try { localStorage.setItem('gangdan-settings', JSON.stringify(settings)); } catch { /* 저장이 막혀도 계속 사용 */ }
}
