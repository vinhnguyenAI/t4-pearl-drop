import { createGame } from './game.js';
import { call } from './api.js';
import { saved, save } from './save.js';
import { slip, day } from './slip.js';
import * as sound from './audio.js';
import { TOPPINGS, DEFAULT_TARGETS, NICK_A, NICK_B, nickname, validNick, tierFor, toppings, PRIZE } from './rules.js';

const $ = (id) => document.getElementById(id);
const n = (v) => v.toLocaleString('en-GB');
const pick = (l) => Math.floor(Math.random() * l.length);
const COUNTDOWN = 3.25; // the song's "Camden boba" lands on Go

const device = saved('device') || save('device', Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => (b % 36).toString(36)).join(''));
if (!validNick(saved('nick'))) save('nick', [pick(NICK_A), pick(NICK_B)]);
let targets = saved('targets', DEFAULT_TARGETS), ticket = null, board = null, legends = [], reward = saved('reward'), older = [], prize = saved('prize');
let hello = null, live = null, passed = null, solo = false;

const game = createGame($('play'), { onScore, onStreak: (m) => m > 2 && cheer(`${m} times points`), onEnd: finish });

function showNick() { document.querySelectorAll('[data-nick]').forEach((e) => { e.textContent = nickname(saved('nick')); }); }
function view(name) {
  $('stage').dataset.view = name;
  for (const v of ['home', 'ready', 'hud', 'result']) $(v).hidden = v !== name;
  if (name === 'home') { game.demo(); const has = current(); $('showReward').hidden = !has; $('showReward').textContent = has && has.kind === 'drink' ? 'My free drink' : 'My reward'; }
}
const alive = (r) => r && r.expires > Date.now();
const current = () => (alive(prize) && !prize.used ? prize : alive(reward) ? reward : older[0] || null);
const slips = () => { const c = current(); return [c, ...older.filter((r) => r !== c)].filter(Boolean).map((r) => slip(r)); };

function take(r) {
  solo = !!r.solo; document.querySelectorAll('[data-online]').forEach((e) => { e.hidden = solo; });
  if (r.targets) targets = save('targets', r.targets);
  if (r.ticket) ticket = { t: r.ticket, at: Date.now() };
  if (r.board) board = r.board;
  if (r.legends) legends = r.legends;
  if ('reward' in r) reward = save('reward', r.reward);
  if (r.older) older = r.older;
  if ('prize' in r) prize = save('prize', r.prize);
}
function connect() {
  hello = call({ do: 'hello', device }).then((r) => { if (!r.ok) throw new Error(r.error); take(r); if ($('stage').dataset.view === 'home') view('home'); if ($('boardBox').open) drawBoard(); return true; }).catch(() => false);
  return hello;
}

// ---- a round ----
let busy = false;
async function start() {
  if (busy) return; busy = true;
  sound.unlock(); $('start').textContent = $('again').textContent = 'Getting your order';
  await Promise.race([game.ready, new Promise((ok) => setTimeout(ok, 6000))]).catch(() => {});
  if (ticket && Date.now() - ticket.at > 5 * 36e5) ticket = null;
  if (!ticket) { await Promise.race([hello, new Promise((ok) => setTimeout(ok, 5000))]); if (!ticket) await Promise.race([connect(), new Promise((ok) => setTimeout(ok, 6000))]); }
  $('start').textContent = 'Play'; $('again').textContent = 'Play again'; busy = false;
  live = ticket; ticket = null; passed = null;
  const seed = live ? Number(live.t.split('.')[1]) : (Math.random() * 2 ** 32) >>> 0;
  const order = game.prepare(seed, targets.legendary);
  $('drink').textContent = order.drink; $('note').textContent = order.note;
  $('catch').replaceChildren(...order.want.map((k) => { const li = document.createElement('li'), i = document.createElement('i'); i.className = `it ${k}`; li.append(i, TOPPINGS[k]); return li; }));
  $('want').replaceChildren(...order.want.map((k) => { const i = document.createElement('i'); i.className = `it ${k}`; i.title = TOPPINGS[k]; return i; }));
  $('score').textContent = '0'; $('goal').textContent = live ? goalText(null) : 'No signal, so this one is for fun';
  view('ready');
  const from = performance.now(), since = () => (performance.now() - from) / 1000;
  sound.startSong(0, since);
  for (let c = 3; c > 0; c--) { count(c); sound.sfx.tick(); await until(from + (COUNTDOWN - (c - 1) * (COUNTDOWN / 3)) * 1000); }
  count('Go'); sound.sfx.go(); view('hud'); game.go();
  if (document.hidden) pause();
}
const until = (t) => new Promise((ok) => setTimeout(ok, Math.max(0, t - performance.now())));
function pop(e, text) { e.textContent = text; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); }
const count = (t) => { pop($('count'), t); setTimeout(() => { if ($('count').textContent === String(t)) $('count').textContent = ''; }, 850); };
const cheer = (t) => pop($('cheer'), t);

const NAME = { medium: 'Medium', hard: 'Hard', legendary: 'Legendary' };
const goalText = (tier) => { const up = { null: 'medium', medium: 'hard', hard: 'legendary' }[tier]; return up ? `${toppings(PRIZE[up])} at ${n(targets[up])}` : 'Legendary. All 3 toppings won'; };
const RANK = [null, 'medium', 'hard', 'legendary'];
function onScore(s) {
  $('score').textContent = n(s.score);
  const tier = tierFor(s.score, targets);
  if (RANK.indexOf(tier) > RANK.indexOf(passed)) {
    passed = tier; sound.sfx.tier();
    cheer(live ? `${toppings(PRIZE[tier])}!` : `${NAME[tier]}!`);
  }
  if (live) $('goal').textContent = goalText(tier);
}
function pause() { if (!game.playing) return; game.hold(true); sound.stopSong(); $('paused').hidden = false; }
$('paused').onclick = () => { $('paused').hidden = true; sound.unlock(); game.hold(false); sound.startSong(COUNTDOWN + game.clock); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---- the result ----
async function finish({ state, caught }) {
  sound.stopSong(0.4);
  const tier = tierFor(state.score, targets), msg = live && { do: 'finish', device, ticket: live.t, caught, nick: saved('nick') };
  await new Promise((ok) => setTimeout(ok, 650));
  $('best').textContent = `Your best: ${n(save('best', Math.max(saved('best', 0), state.score)))}`;
  $('final').textContent = n(state.score); $('slip').replaceChildren(); view('result'); $('result').scrollTop = 0; $('again').focus({ preventScroll: true });
  if (!msg) { words(state.score, tier); $('say').textContent = "We couldn't reach the shop, so this round didn't count. Check your signal and play again."; connect(); return; }
  words(state.score, tier);
  if (tier) { $('say').textContent = 'Printing your label'; save('owed', msg); }
  send(msg, state.score, tier);
}
function words(score, tier) {
  $('verdict').textContent = tier === 'legendary' ? 'Legendary!' : tier ? `You won ${toppings(PRIZE[tier])}` : score >= targets.medium * 0.7 ? 'So close' : 'Good warm-up';
  $('say').textContent = tier ? '' : `${n(targets.medium - score)} more wins you a free topping. Catch 8 in a row to double your points.`;
  if (!tier) ladder(score);
}
function ladder(score) {
  const ul = document.createElement('ul'); ul.className = 'tries';
  for (const [k, what] of [['medium', 'Medium: 1 free topping'], ['hard', 'Hard: 2 free toppings'], ['legendary', 'Legendary: 3 free toppings']]) {
    const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b'); a.textContent = what; b.textContent = n(targets[k]); if (score >= targets[k]) li.className = 'hit'; li.append(a, b); ul.append(li);
  }
  $('slip').replaceChildren(ul);
}
async function send(msg, score, tier) {
  let r = null;
  try { r = await call(msg); } catch { /* handled below */ }
  if ($('stage').dataset.view !== 'result' && r?.ok) { take(r); save('owed', null); return; }
  if (!r) {
    if (!tier) { connect(); return; }
    $('say').textContent = "Your win is saved on this phone, but we couldn't reach the shop to print the code.";
    const b = document.createElement('button'); b.className = 'plain'; b.textContent = 'Print my code'; b.onclick = () => { b.remove(); $('say').textContent = 'Printing your label'; send(msg, score, tier); };
    $('slip').replaceChildren(b); return;
  }
  save('owed', null);
  if (!r.ok) { $('say').textContent = "This round couldn't be checked, so it didn't count. Play again for a fresh one."; connect(); return; }
  take(r); $('final').textContent = n(r.score);
  const place = r.rank ? ` You're number ${r.rank} this week.` : '';
  if (!r.tier) return;
  words(r.score, r.tier);
  const more = r.tier !== 'legendary' && !(r.reward?.used) ? ` ${goalText(r.reward?.count > 1 ? 'hard' : 'medium')} if you want more.` : '';
  if (r.fresh) { $('say').textContent = `${r.upgraded ? 'Your reward just went up. Use this new code.' : 'Show this when you pay for a drink.'}${more}${place}`; sound.sfx.print(); }
  else if (r.reward?.used) $('say').textContent = `You've used this week's reward. You can win another after ${day(r.reward.expires)}.${place}`;
  else if (r.reward) $('say').textContent = `You already have ${toppings(r.reward.count || 1)} this week.${r.reward.count > 2 ? '' : more}${place}`;
  else $('say').textContent = `Today's toppings have all been won. Try again tomorrow.${place}`;
  if (r.reward) $('slip').replaceChildren(slip(r.reward, r.fresh));
}

// ---- sheets ----
function line(name, score, you) { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('b'); a.textContent = name; b.textContent = n(score); if (you) li.className = 'you'; li.append(a, b); return li; }
function drawBoard() {
  $('hardAt').textContent = n(targets.hard);
  const none = document.createElement('li'); none.className = 'none'; none.textContent = board ? 'Nobody yet this week. Go first.' : 'Scores will show here once you have signal.';
  $('board').replaceChildren(...(board?.length ? board.map((r) => line(r.name, r.score, r.you)) : [none]));
  $('fameNote').textContent = `Everyone who has scored ${n(targets.legendary)} or more.`;
  $('fame').replaceChildren(...legends.map((l) => { const li = document.createElement('li'); li.textContent = l.name; return li; }));
}
const openBoard = () => { drawBoard(); $('boardBox').showModal(); connect(); };
$('openBoard').onclick = $('board2').onclick = openBoard;
$('openRules').onclick = () => { [['r1', 'medium'], ['r2', 'hard'], ['r3', 'legendary']].forEach(([i, k]) => { $(i).textContent = n(targets[k]); }); $('rulesBox').showModal(); };
$('shuffle').onclick = () => { save('nick', [pick(NICK_A), pick(NICK_B)]); showNick(); };
$('showReward').onclick = async () => { $('slip2').replaceChildren(...slips()); $('rewardBox').showModal(); if (await connect()) $('slip2').replaceChildren(...slips()); };
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
$('start').onclick = $('again').onclick = start; $('home2').onclick = () => view('home');
const label = () => { $('sound').textContent = sound.on ? 'Sound on' : 'Sound off'; $('sound').setAttribute('aria-pressed', sound.on); };
$('sound').onclick = () => { sound.unlock(); sound.toggle(); label(); };
$('share').onclick = async () => {
  const text = `I scored ${$('final').textContent} on Pearl Drop at T4 Camden. Beat me and win free toppings.`, url = location.href.split(/[?#]/)[0];
  try { if (navigator.share) await navigator.share({ title: 'Pearl Drop', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); $('share').textContent = 'Link copied'; setTimeout(() => { $('share').textContent = 'Challenge a friend'; }, 2000); } } catch { /* closed */ }
};

showNick(); label(); view('home');
connect().then(async (ok) => { // a win that never reached the shop last time
  const owed = saved('owed'); if (!ok || !owed) return;
  try { const r = await call(owed); save('owed', null); if (r.ok) { take(r); if ($('stage').dataset.view === 'home') view('home'); } } catch { /* next time */ }
});
(window.requestIdleCallback || setTimeout)(() => sound.preload());
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__game = game;
