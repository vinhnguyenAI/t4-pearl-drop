const KEY = 'pearl-drop';
let data = {};
try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage blocked: keep going in memory */ }
export const saved = (k, fallback = null) => (k in data ? data[k] : fallback);
export function save(k, v) { data[k] = v; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* fine */ } return v; }
