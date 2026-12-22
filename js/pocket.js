// Rewards without a server. The winning phone makes a code that carries its own date and
// check digits. The shop phone checks those and remembers each code's two visits:
// a first paid drink starts the reward, and a later paid drink gets the toppings.
import { scoreRound, tierFor, isOffPeak, goodPicks, DEFAULT_TARGETS, PRIZE } from './rules.js';

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const DAY = 864e5, LIFE = 7; // days
const london = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value])); return { day: Date.UTC(p.year, p.month - 1, p.day) / DAY, hour: Number(p.hour) }; };
function mark(day, count, nonce) { // 13 check bits
  let h = 0x7e4ca3d ^ Math.imul(day + 1, 0x9e3779b1) ^ Math.imul(nonce * 4 + count + 7, 0x85ebca6b);
  for (let i = 0; i < 3; i++) { h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); }
  return (h ^ (h >>> 15)) & 0x1fff;
}
const lastMoment = (day) => day * DAY + 23 * 36e5 - 1; // 11pm or midnight in London, always that same date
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
  return { code: `T4-${s.slice(0, 4)}-${s.slice(4)}`, id: `${today - age}.${nonce}`, count, age, won: (today - age) * DAY + DAY / 2, expires: lastMoment(today - age + LIFE) };
}

export function makePocket({ store, now = Date.now, random = Math.random }) {
  const get = (k, d) => { try { return JSON.parse(store.getItem(`pearl-shop:${k}`)) ?? d; } catch { return d; } };
  const put = (k, v) => store.setItem(`pearl-shop:${k}`, JSON.stringify(v));
  const ticket = () => `${now()}.${Math.floor(random() * 2 ** 32)}.solo`;
  const reward = () => { const r = get('reward', null); return r && now() <= r.expires ? r : null; };
  // An older reward may already have been started at the shop, so keep showing it for its second week.
  const older = () => [get('earlier', null), get('reward', null)].filter((r) => r && now() > r.expires && now() <= r.expires + LIFE * DAY);
  function check(raw) {
    const c = readCode(raw, now());
    if (!c) return { ok: true, state: 'unknown', code: String(raw || '').slice(0, 14) };
    const u = get('used', {})[c.id] || {}, today = london(now()).day, from = u.s ? london(u.s).day : 0;
    const base = { ok: true, kind: 'topping', dayOnly: true, now: now(), ...c, started: u.s || 0, receipt: !!u.r, used: u.t || 0, topping: u.k || '' };
    if (u.t) return { ...base, state: 'used' };
    if (!u.s) return { ...base, state: c.age > LIFE ? 'expired' : 'new' };
    base.expires = lastMoment(from + LIFE);
    if (today <= from) return { ...base, state: 'wait' };
    if (today > from + LIFE) return { ...base, state: 'expired' };
    return { ...base, state: isOffPeak(london(now()).hour) ? 'valid' : 'peak' };
  }
  function keep(c, change) { // false if private browsing or full storage stopped the save
    const all = get('used', {}); all[c.id] = { ...all[c.id], ...change, c: c.code };
    for (const k of Object.keys(all)) if (now() - (all[k].t || all[k].s) > 110 * DAY) delete all[k];
    try { put('used', all); } catch { return false; }
    const saved = get('used', {})[c.id] || {}; return Object.keys(change).every((k) => saved[k] === change[k]);
  }
  const jobs = {
    hello: () => ({ ok: true, solo: true, ticket: ticket(), targets: DEFAULT_TARGETS, board: [], legends: [], reward: reward(), older: older(), prize: null }),
    finish({ ticket: t, caught }) {
      const r = scoreRound(Number(String(t).split('.')[1]), caught); if (!r) return { ok: false, error: 'bad-round' };
      const tier = tierFor(r.score, DEFAULT_TARGETS); let fresh = false;
      const old = reward(), count = PRIZE[tier] || 0;
      if (count > (old ? old.count : 0)) {
        if (!old && get('reward', null)) put('earlier', get('reward', null));
        const won = old ? old.won : now(), nonce = old ? old.nonce : Math.floor(random() * 2 ** 18), code = makeCode(won, nonce, count);
        put('reward', { kind: 'topping', code, count, nonce, won, expires: readCode(code, now()).expires, used: 0, topping: '' }); fresh = true;
      }
      return { ok: true, solo: true, score: r.score, best: r.best, tier, targets: DEFAULT_TARGETS, fresh, upgraded: fresh && !!old, reward: reward(), older: older(), rank: null, board: [], ticket: ticket() };
    },
    check: ({ code }) => check(code),
    start({ code, receipt }) { // a receipt from an earlier day counts as the first drink
      const c = check(code); if (c.state !== 'new') return c;
      if (!keep(c, receipt === true ? { s: now() - DAY, r: 1 } : { s: now() })) return { ok: false, error: 'not-saved' };
      return { ...check(code), state: 'started' };
    },
    redeem({ code, toppings, anyway }) {
      const c = check(code); if (c.state !== 'valid' && !(c.state === 'peak' && anyway === true)) return c;
      if (!goodPicks(toppings, c.count)) return { ok: false, error: 'pick-topping' };
      if (!keep(c, { t: now(), k: toppings.join(), a: c.state === 'peak' ? 1 : 0 })) return { ok: false, error: 'not-saved' };
      return { ...check(code), state: 'redeemed' };
    },
    log() {
      const rows = Object.values(get('used', {})).map((u) => { const at = u.s || u.t, c = readCode(u.c, at); return { code: u.c, count: c.count, kind: 'topping', dayOnly: true, won: c.won, started: u.s || 0, receipt: !!u.r, expires: u.s ? lastMoment(london(u.s).day + LIFE) : c.expires, used: u.t || 0, topping: u.k || '', early: !!u.a }; }).sort((a, b) => (b.used || b.started) - (a.used || a.started));
      return { ok: true, solo: true, rows, days: [], targets: DEFAULT_TARGETS, board: [], now: now() };
    },
  };
  return (m) => (jobs[m.do] ? jobs[m.do](m) : { ok: false, error: 'unknown-action' });
}
let shared;
export const pocket = (m) => (shared ||= makePocket({ store: localStorage }))(m);
