// The printed cup label that carries a reward.
import qrcode from '../vendor/qrcode.mjs';
import { TOPPINGS, OFFPEAK, toppings } from './rules.js';
const uk = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o });
export const day = (t) => uk({ weekday: 'short', day: 'numeric', month: 'short' }).format(t);
export const clockTime = (t) => uk({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
export function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), ns = 'http://www.w3.org/2000/svg';
  let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', `0 0 ${n} ${n}`); s.setAttribute('shape-rendering', 'crispEdges'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Code for staff to scan');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('fill', '#10292c'); s.append(p); return s;
}
export function slip(reward, print = false) {
  const free = reward.kind === 'drink', box = el('div', `label slip${print ? ' print' : ''}${reward.used ? ' used' : ''}`);
  box.append(el('h3', '', free ? 'One free drink' : toppings(reward.count || 1)));
  if (!free) { const t = el('div', 'tops'); for (const k of Object.keys(TOPPINGS)) { const i = el('i', `it ${k}`); i.title = TOPPINGS[k]; t.append(i); } box.append(t); }
  box.append(el('p', 'code', reward.code), qr(new URL(`staff/#${reward.code}`, location.href.split(/[?#]/)[0]).href));
  if (free) box.append(el('p', '', `Top score of the week! Show this at the counter ${OFFPEAK}.`), el('p', 'when', `Use it by the end of ${day(reward.expires)}`));
  else {
    const steps = el('ol', 'steps'), many = reward.count > 1;
    steps.append(el('li', '', Date.now() > reward.expires ? 'You bought a drink and staff started your reward.' : `Buy a drink by ${day(reward.expires)} and show this at the counter to start your reward.`),
      el('li', '', `Get your free topping${many ? 's' : ''} on your second drink. Come back from the next day, within 7 days, ${OFFPEAK}.${many ? ' More than 1 topping needs a large.' : ''}`));
    box.append(steps);
  }
  if (reward.used) box.append(el('p', 'stamp', `Used ${day(reward.used)}, ${clockTime(reward.used)}`));
  return box;
}
