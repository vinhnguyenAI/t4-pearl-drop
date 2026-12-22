// The round itself: drawing, movement and catching. Knows nothing about rewards.
import { schedule, orderFor, apply, START, ROUND, CUP_HALF, multiplier } from './rules.js';
import { sfx } from './audio.js';

const ART = { items: 'items.webp', cup: 'cup.webp', teas: 'teas.webp', badge: 'badge.webp' };
const STRIP = ['pearl', 'gold', 'grass', 'greentea', 'pudding', 'chicken', 'chilli'];
const TEAS = ['milk', 'taro', 'matcha'];
const CELL = 176, CUP_W = 278, CUP_H = 460;     // sprite sizes
const TEA_TOP = 40, TEA_BOTTOM = 440;           // tea depth inside the cup sprite
const HORIZON = 0.79, SCENE = { w: 900, h: 1950 }; // where the counter starts in the backdrop
const BULBS = 15;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function createGame(canvas, { onScore = () => {}, onStreak = () => {}, onEnd = () => {} }) {
  const g = canvas.getContext('2d');
  const art = {};
  const ready = Promise.all(Object.entries(ART).map(([k, f]) => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => { art[k] = im; ok(); }; im.onerror = no; im.src = `assets/${f}`;
  })));
  let W = 1, H = 1, cupW = 1, cupH = 1, base = 1, mouth = 1, size = 1;
  let mode = 'demo', items = [], next = 0, state = START, caught = [], order = orderFor(1);
  let clock = 0, last = 0, held = false, goal = 1600;
  let x = 0.5, aim = 0.5, lean = 0, level = 0, shake = 0, flash = 0, keys = 0;
  let pile = [], bits = [], words = [], strays = [];

  function resize() {
    const r = canvas.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
    W = r.width; H = r.height; canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0);
    const k = Math.max(W / SCENE.w, H / SCENE.h);
    const horizon = H - SCENE.h * k * (1 - HORIZON);
    cupW = W * CUP_HALF * 2; cupH = cupW * CUP_H / CUP_W;
    base = Math.min(H - 50, horizon + Math.max(22, H * 0.045)); mouth = base - cupH * 0.95; size = W * 0.142;
    canvas.parentElement.style.setProperty('--horizon', `${horizon}px`); canvas.parentElement.style.setProperty('--mouth', `${mouth}px`);
  }

  const pileSpot = (n) => {
    const row = Math.floor(n / 5), i = n % 5, half = mix(84, 100, Math.min(1, row / 7));
    return { x: CUP_W / 2 + (i - 2 + (row % 2 ? 0.45 : -0.05)) * (half * 0.44) + Math.sin(n * 7.3) * 4, y: 419 - row * 31 + Math.cos(n * 5.1) * 5, turn: Math.sin(n * 3.7) * 0.6 };
  };
  function intoCup(kind) { if (pile.length < 34) pile.push({ kind, ...pileSpot(pile.length), drop: 0 }); }

  function sprite(kind, cx, cy, s, turn = 0, alpha = 1) {
    const i = STRIP.indexOf(kind);
    g.save(); g.globalAlpha *= alpha; g.translate(cx, cy); if (turn) g.rotate(turn);
    g.drawImage(art.items, i * CELL, 0, CELL, CELL, -s / 2, -s / 2, s, s); g.restore();
  }

  function burst(cx, cy, colour, n) {
    if (calm) n = Math.min(n, 3);
    for (let i = 0; i < n; i++) { const a = -Math.PI * (0.12 + 0.76 * Math.random()), v = 90 + Math.random() * 190; bits.push({ x: cx + (Math.random() - 0.5) * cupW * 0.5, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 1.6 + Math.random() * 3.2, life: 0.55, colour }); }
  }
  function say(text, cx, cy, colour, big) { words.push({ text, x: clamp(cx, 34, W - 34), y: cy, life: 0.75, colour, big }); }

  function land(it) {
    const reach = CUP_HALF * (it.good ? 1.1 : 0.7); // kind to good catches, forgiving on near misses
    const cx = it.x * W;
    if (Math.abs(it.x - x) > reach) { strays.push({ kind: it.kind, x: cx, y: mouth, vy: (mouth / it.fall) * 1.3, vx: 0, turn: it.spin, life: 1 }); return; }
    const was = multiplier(state.streak);
    state = apply(state, it); caught.push(it.id);
    const tea = { milk: '#e9c39a', taro: '#c7a6dd', matcha: '#a9cf6a' }[order.tea];
    if (it.good) {
      intoCup(it.kind); burst(cx, mouth, it.kind === 'gold' ? '#ffc766' : tea, it.kind === 'gold' ? 22 : 7);
      say(`+${state.delta}`, cx, mouth - 18, it.kind === 'gold' ? '#ffc766' : '#fff6e0', it.kind === 'gold');
      if (it.kind === 'gold') sfx.gold(); else sfx.plop(state.streak);
      const now = multiplier(state.streak); if (now > was) onStreak(now);
      navigator.vibrate?.(it.kind === 'gold' ? 30 : 8);
    } else {
      flash = 1; shake = calm ? 0 : 1; strays.push({ kind: it.kind, x: cx, y: mouth - 6, vy: -330, vx: (it.x < 0.5 ? 1 : -1) * 120, turn: it.spin, life: 1, out: true });
      burst(cx, mouth, tea, 12); say(`${state.delta}`, cx, mouth - 26, '#ffb3ad', true); sfx.bad(); navigator.vibrate?.([40, 30, 40]);
    }
    onScore(state);
  }

  function step(dt) {
    if (keys) aim = clamp(aim + keys * dt * 1.5, 0.115, 0.885);
    if (mode === 'demo') aim = demoAim();
    const was = x; x += clamp((aim - x) * Math.min(1, dt * 22), -dt * 4.2, dt * 4.2);
    lean = mix(lean, clamp((x - was) / dt * 0.075, -0.16, 0.16), Math.min(1, dt * 12));
    level = mix(level, clamp(state.score / goal, 0, 1), Math.min(1, dt * 5));
    shake = Math.max(0, shake - dt * 3.4); flash = Math.max(0, flash - dt * 2.6);
    if (mode !== 'wait') clock += dt;
    if (mode !== 'wait') while (next < items.length && items[next].land <= clock) { mode === 'demo' ? demoLand(items[next++]) : land(items[next++]); }
    for (const p of pile) p.drop = Math.min(1, p.drop + dt * 5);
    for (const b of bits) { b.vy += 620 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; }
    for (const w of words) { w.y -= 46 * dt; w.life -= dt; }
    for (const s of strays) {
      s.vy += 900 * dt; s.y += s.vy * dt; s.x += s.vx * dt; s.turn += dt * 2; s.life -= dt * (s.out ? 1.1 : 1.7);
      if (!s.out && s.y > base - size * 0.35 && s.vy > 0) { s.y = base - size * 0.35; s.vy *= -0.34; }
    }
    bits = bits.filter((b) => b.life > 0); words = words.filter((w) => w.life > 0); strays = strays.filter((s) => s.life > 0);
    if (mode === 'play' && clock >= ROUND) { mode = 'over'; onEnd({ state, caught }); }
    if (mode === 'demo' && next >= items.length) demo();
  }

  // Before you press Play, the cup quietly plays by itself.
  function demoAim() { const it = items[next]; return it ? it.x : 0.5; }
  function demoLand(it) { if (it.good) { intoCup(it.kind); burst(it.x * W, mouth, '#e9c39a', 5); state = { ...state, score: state.score + 34 }; } if (pile.length > 24) { pile = []; state = START; } }

  function bulbs() {
    const left = mode === 'play' ? ROUND - clock : mode === 'over' ? 0 : ROUND;
    const y0 = H > 700 ? 98 : 88;
    const at = (i) => { const t = i / (BULBS - 1), u = (t * 2) % 1 || (t === 1 ? 1 : 0); return { x: mix(-6, W + 6, t), y: y0 + Math.sin(Math.PI * (t === 1 ? 0 : u)) * 26 }; };
    g.strokeStyle = '#04272dcc'; g.lineWidth = 1.6; g.beginPath();
    for (let k = 0; k <= 60; k++) { const t = k / 60, u = (t * 2) % 1; const px = mix(-6, W + 6, t), py = y0 + Math.sin(Math.PI * u) * 26; k ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
    for (let i = 0; i < BULBS; i++) {
      const p = at(i), share = clamp(left / (ROUND / BULBS) - (BULBS - 1 - i), 0, 1); // go out one by one, left to right
      const hurry = left < 6 && share > 0 ? 0.65 + 0.35 * Math.sin(clock * 14) : 1, lit = Math.min(1, share * 3) * hurry;
      g.fillStyle = '#04272d'; g.fillRect(p.x - 2.5, p.y - 1, 5, 6);
      if (lit > 0) { const r = g.createRadialGradient(p.x, p.y + 10, 1, p.x, p.y + 10, 19); r.addColorStop(0, `rgba(255,211,130,${0.75 * lit})`); r.addColorStop(1, 'rgba(255,199,102,0)'); g.fillStyle = r; g.fillRect(p.x - 19, p.y - 9, 38, 38); }
      g.fillStyle = lit > 0 ? `rgb(${mix(60, 255, lit)},${mix(80, 226, lit)},${mix(80, 160, lit)})` : '#2c5559'; g.beginPath(); g.arc(p.x, p.y + 9, 5.2, 0, 7); g.fill();
    }
  }

  function cup() {
    const k = cupW / CUP_W, cx = x * W;
    g.save(); g.translate(cx, base);
    g.fillStyle = '#02242a55'; g.beginPath(); g.ellipse(0, -2, cupW * 0.42, cupW * 0.075, 0, 0, 7); g.fill();
    g.rotate(lean); g.scale(k, k); g.translate(-CUP_W / 2, -CUP_H + 6);
    if (level > 0.004) {
      const top = mix(TEA_BOTTOM, TEA_TOP, level * 0.97), i = TEAS.indexOf(order.tea), half = mix(100, 124, (TEA_BOTTOM - top) / (TEA_BOTTOM - TEA_TOP));
      g.save(); g.beginPath(); g.rect(0, top, CUP_W, CUP_H - top); g.clip(); g.globalAlpha = 0.93; g.drawImage(art.teas, i * CUP_W, 0, CUP_W, CUP_H, 0, 0, CUP_W, CUP_H); g.restore();
      g.fillStyle = { milk: '#f1d8b9', taro: '#dcc6ea', matcha: '#c3dc8d' }[order.tea];
      g.beginPath(); g.ellipse(CUP_W / 2, top, half, 11, -lean * 0.7, 0, 7); g.fill();
    }
    for (const p of pile) sprite(p.kind, p.x, mix(90, p.y, p.drop * p.drop), 47, p.turn);
    g.drawImage(art.cup, 0, 0);
    const b = 158; g.drawImage(art.badge, CUP_W / 2 - b / 2, 222 - b / 2, b, b);
    if (flash > 0) { g.globalCompositeOperation = 'source-atop'; }
    g.restore();
    if (flash > 0) { g.save(); g.globalAlpha = flash * 0.5; const r = g.createRadialGradient(cx, mouth + cupH * 0.4, 10, cx, mouth + cupH * 0.4, cupW * 1.3); r.addColorStop(0, '#ff3b2f'); r.addColorStop(1, '#ff3b2f00'); g.fillStyle = r; g.fillRect(cx - cupW * 1.4, mouth - cupH * 0.5, cupW * 2.8, cupH * 2); g.restore(); }
    const m = multiplier(state.streak);
    if (mode === 'play' && m > 1) {
      const px = cx + (x > 0.76 ? -1 : 1) * cupW * 0.62, py = mouth + 12;
      g.fillStyle = '#d91a2a'; g.beginPath(); g.arc(px, py, 19, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#fff'; g.font = '800 17px Figtree, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`×${m}`, px, py + 1);
    }
  }

  function draw() {
    g.clearRect(0, 0, W, H);
    if (!art.items || !art.cup || !art.teas || !art.badge) return;
    g.save(); if (shake) g.translate(Math.sin(clock * 90) * 7 * shake, Math.cos(clock * 70) * 4 * shake);
    if (mode !== 'demo') bulbs();
    for (const s of strays) if (!s.out) sprite(s.kind, s.x, s.y, size, s.turn, clamp(s.life * 2, 0, 1));
    if (mode !== 'wait') for (let i = next; i < items.length; i++) {
      const it = items[i], t = 1 - (it.land - clock) / it.fall; if (t < 0) { if (it.land - 2.6 > clock) break; continue; }
      const y = mix(-size, mouth, Math.pow(t, 1.22)), px = it.x * W;
      if (it.kind === 'gold') { const r = g.createRadialGradient(px, y, size * 0.3, px, y, size * 1.05); r.addColorStop(0, '#ffc766aa'); r.addColorStop(1, '#ffc76600'); g.fillStyle = r; g.fillRect(px - size * 1.1, y - size * 1.1, size * 2.2, size * 2.2); }
      sprite(it.kind, px, y, size * (it.kind === 'pearl' || it.kind === 'gold' ? 0.92 : 1.06), it.kind === 'pudding' ? it.spin * 0.25 : it.spin * (0.4 + t * 1.2), mode === 'demo' ? clamp((y - H * 0.36) / 60, 0, 1) : 1);
    }
    cup();
    for (const s of strays) if (s.out) sprite(s.kind, s.x, s.y, size, s.turn, clamp(s.life * 2, 0, 1));
    for (const b of bits) { g.globalAlpha = clamp(b.life * 3, 0, 1); g.fillStyle = b.colour; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
    for (const w of words) { g.globalAlpha = clamp(w.life * 3, 0, 1); g.font = `400 ${w.big ? 32 : 23}px "Young Serif", serif`; g.strokeStyle = '#043a42'; g.lineWidth = 4; g.strokeText(w.text, w.x, w.y); g.fillStyle = w.colour; g.fillText(w.text, w.x, w.y); }
    g.restore(); g.globalAlpha = 1;
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    if (!held) { let left = dt; while (left > 0) { const d = Math.min(left, 1 / 60); step(d); left -= d; } draw(); }
    requestAnimationFrame(frame);
  }

  // Slide anywhere on the screen. A little extra travel means thumbs needn't reach the very edge.
  const point = (e) => { const r = canvas.getBoundingClientRect(); aim = clamp(0.5 + ((e.clientX - r.left) / r.width - 0.5) * 1.12, 0.115, 0.885); };
  canvas.addEventListener('pointerdown', (e) => { if (mode === 'demo') return; try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ } point(e); });
  canvas.addEventListener('pointermove', (e) => { if (mode !== 'demo' && (e.pointerType === 'mouse' || e.buttons || e.pressure > 0)) point(e); });
  addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') keys = -1; if (e.key === 'ArrowRight') keys = 1; });
  addEventListener('keyup', (e) => { if (e.key === 'ArrowLeft' && keys < 0) keys = 0; if (e.key === 'ArrowRight' && keys > 0) keys = 0; });
  addEventListener('resize', resize); new ResizeObserver(resize).observe(canvas);

  function reset(seed) { items = schedule(seed); order = orderFor(seed); next = 0; state = START; caught = []; clock = 0; pile = []; bits = []; words = []; strays = []; level = 0; shake = flash = 0; }
  function demo() { const keep = pile, s = state; reset((Math.random() * 2 ** 32) >>> 0); items = items.filter((i) => i.good && i.kind !== 'gold' && i.land < 12); pile = keep; state = s; mode = 'demo'; }
  resize(); demo(); requestAnimationFrame(frame);

  return {
    ready, demo,
    prepare(seed, top) { reset(seed); goal = top; mode = 'wait'; aim = 0.5; return order; },
    go() { clock = 0; mode = 'play'; },
    hold(v) { held = v; }, get playing() { return mode === 'play'; }, get clock() { return clock; }, get next() { return items[next]; },
    steer(v) { aim = v; },
  };
}
