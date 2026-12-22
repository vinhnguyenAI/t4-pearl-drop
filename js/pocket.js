// Rewards without a server. The winning phone makes a code that carries its own date and
// check digits. The shop phone checks those and remembers which codes it has redeemed.
import { scoreRound, tierFor, isOffPeak, goodPicks, DEFAULT_TARGETS, PRIZE } from './rules.js';

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const DAY = 864e5, LIFE = 7; // days
const london = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value])); return { day: Date.UTC(p.year, p.month - 1, p.day) / DAY, hour: Number(p.hour) }; };
function mark(day, count, nonce) { // 13 check bits
  let h = 0x7e4ca3d ^ Math.imul(day + 1, 0x9e3779b1) ^ Math.imul(nonce * 4 + count + 7, 0x85ebca6b);
  for (let i = 0; i < 3; i++) { h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); }
  return (h ^ (h >>> 15)) & 0x1fff;
}
export function makeCode(t, nonce, count = 1) {
  const day = london(t).day % 128, id = nonce & 0x3ffff;
  let v = BigInt(day) << 33n | BigInt(count) << 31n | BigInt(id) << 13n | BigInt(mark(day, count, id)), s = '';
  for (let i = 0; i < 8; i++) { s = ABC[Number(v & 31n)] + s; v >>= 5n; }
  return `T4-${s.slice(0, 4)}-${s.slice(4)}`;
}
export function readCode(raw, t) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^T4(?=.{8}$)/, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  if (s.length !== 8) return null;
  const v = [...s].reduce((a, c) => a * 32n + BigInt(ABC.indexOf(c)), 0n);
  const day = Number(v >> 33n), count = Number(v >> 31n & 3n), nonce = Number(v >> 13n & 0x3ffffn);
  if (!count || mark(day, count, nonce) !== Number(v & 0x1fffn)) return null;
  const today = london(t).day, age = (((today % 128) - day) % 128 + 128) % 128;
  // An upgraded code keeps its number, so using either version uses up both.
  return { code: `T4-${s.slice(0, 4)}-${s.slice(4)}`, id: `${today - age}.${nonce}`, count, age, won: (today - age) * DAY + DAY / 2, expires: (today - age + LIFE) * DAY + 23 * 36e5 - 1 }; // 11pm or midnight in London, always that same date
}

export function makePocket({ store, now = Date.now, random = Math.random }) {
  const get = (k, d) => { try { return JSON.parse(store.getItem(`pearl-shop:${k}`)) ?? d; } catch { return d; } };
  const put = (k, v) => store.setItem(`pearl-shop:${k}`, JSON.stringify(v));
  const ticket = () => `${now()}.${Math.floor(random() * 2 ** 32)}.solo`;
  const reward = () => { const r = get('reward', null); return r && now() <= r.expires ? r : null; };
  function check(raw) {
    const c = readCode(raw, now());
    if (!c) return { ok: true, state: 'unknown', code: String(raw || '').slice(0, 14) };
    const u = get('used', {})[c.id], base = { ok: true, kind: 'topping', dayOnly: true, now: now(), ...c, used: u ? u.t : 0, topping: u ? u.k : '' };
    if (u) return { ...base, state: 'used' };
    if (c.age > LIFE) return { ...base, state: 'expired' };
    return { ...base, state: isOffPeak(london(now()).hour) ? 'valid' : 'peak' };
  }
  const jobs = {
    hello: () => ({ ok: true, solo: true, ticket: ticket(), targets: DEFAULT_TARGETS, board: [], legends: [], reward: reward(), prize: null }),
    finish({ ticket: t, caught }) {
      const r = scoreRound(Number(String(t).split('.')[1]), caught); if (!r) return { ok: false, error: 'bad-round' };
      const tier = tierFor(r.score, DEFAULT_TARGETS); let fresh = false;
      const old = reward(), count = PRIZE[tier] || 0;
      if (count > (old ? old.count : 0)) {
        const won = old ? old.won : now(), nonce = old ? old.nonce : Math.floor(random() * 2 ** 18), code = makeCode(won, nonce, count);
        put('reward', { kind: 'topping', code, count, nonce, won, expires: readCode(code, now()).expires, used: 0, topping: '' }); fresh = true;
      }
      return { ok: true, solo: true, score: r.score, best: r.best, tier, targets: DEFAULT_TARGETS, fresh, upgraded: fresh && !!old, reward: reward(), rank: null, board: [], ticket: ticket() };
    },
    check: ({ code }) => check(code),
    redeem({ code, toppings, anyway }) {
      const c = check(code); if (c.state !== 'valid' && !(c.state === 'peak' && anyway === true)) return c;
      if (!goodPicks(toppings, c.count)) return { ok: false, error: 'pick-topping' };
      const used = get('used', {}); used[c.id] = { c: c.code, t: now(), k: toppings.join(), a: c.state === 'peak' ? 1 : 0 };
      for (const k of Object.keys(used)) if (now() - used[k].t > 120 * DAY) delete used[k];
      put('used', used);
      if (!get('used', {})[c.id]) return { ok: false, error: 'not-saved' }; // private browsing or full storage
      return { ...c, state: 'redeemed', used: used[c.id].t, topping: used[c.id].k };
    },
    log() {
      const rows = Object.values(get('used', {})).map((u) => { const c = readCode(u.c, u.t); return { code: u.c, count: c.count, kind: 'topping', dayOnly: true, won: c.won, expires: c.expires, used: u.t, topping: u.k, early: !!u.a }; }).sort((a, b) => b.used - a.used);
      return { ok: true, solo: true, rows, days: [], targets: DEFAULT_TARGETS, board: [], now: now() };
    },
  };
  return (m) => (jobs[m.do] ? jobs[m.do](m) : { ok: false, error: 'unknown-action' });
}
let shared;
export const pocket = (m) => (shared ||= makePocket({ store: localStorage }))(m);
