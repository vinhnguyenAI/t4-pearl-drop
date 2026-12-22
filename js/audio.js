// The shop's own song plays through the round. Effects are made on the spot.
import { saved, save } from './save.js';
let ctx, out, song, music, bytes;
export let on = saved('sound', true);
export function preload() {
  bytes ||= fetch('assets/camden-boba.m4a').then((r) => r.arrayBuffer()).catch(() => null);
}
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) {
    ctx = new AC(); out = ctx.createGain(); out.gain.value = on ? 1 : 0; out.connect(ctx.destination);
    preload();
    bytes.then((b) => b && ctx.decodeAudioData(b, (d) => { song = d; if (late) startSong(late()); }, () => {}));
  }
  ctx.resume?.();
}
export function toggle() { on = save('sound', !on); if (out) out.gain.value = on ? 1 : 0; return on; }
let late = null;
// `at` returns seconds since the countdown began, so a slow download still joins in time.
export function startSong(elapsed, at) {
  if (at) late = at;
  if (!ctx || !song) return;
  late = null; stopSong();
  if (elapsed >= song.duration) return;
  const g = ctx.createGain(); g.gain.value = 0.62; g.connect(out);
  const s = ctx.createBufferSource(); s.buffer = song; s.connect(g); s.start(0, Math.max(0, elapsed)); music = { s, g };
}
export function stopSong(fade = 0.05) {
  late = null;
  if (!music) return;
  const { s, g } = music; music = null;
  try { g.gain.setTargetAtTime(0, ctx.currentTime, fade); s.stop(ctx.currentTime + fade * 5 + 0.05); } catch { /* already ended */ }
}
function tone(freq, len, { type = 'sine', vol = 0.2, to = freq, wait = 0 } = {}) {
  if (!ctx || !on) return;
  const t = ctx.currentTime + wait, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = (n) => 392 * 2 ** (SCALE[Math.min(n, SCALE.length - 1)] / 12);
export const sfx = {
  tick: () => tone(660, 0.09, { vol: 0.16 }),
  go: () => tone(990, 0.28, { vol: 0.2 }),
  plop: (streak) => { const f = note(Math.min(10, Math.floor(streak / 3))); tone(f * 0.7, 0.13, { to: f, vol: 0.24 }); },
  gold: () => [0, 4, 7, 10].forEach((n, i) => tone(note(n), 0.24, { type: 'triangle', vol: 0.17, wait: i * 0.06 })),
  bad: () => { tone(170, 0.26, { type: 'sawtooth', to: 70, vol: 0.15 }); tone(120, 0.2, { type: 'square', to: 60, vol: 0.07 }); },
  tier: () => [2, 4, 5, 7].forEach((n, i) => tone(note(n), 0.32, { type: 'triangle', vol: 0.18, wait: i * 0.09 })),
  print: () => { for (let i = 0; i < 9; i++) tone(210 + (i % 2) * 60, 0.05, { type: 'square', vol: 0.035, wait: i * 0.095 }); },
};
