import { call } from '../js/api.js';
import { API_URL } from '../js/config.js';
import { TOPPINGS, toppings } from '../js/rules.js';
const $ = (id) => document.getElementById(id);
const KEY = 'pearl-drop-staff';
const solo = !API_URL && !new URLSearchParams(location.search).get('api'); // no server: this phone keeps the list, so there is nothing to sign in to
if (solo) { document.querySelectorAll('[data-online]').forEach((e) => { e.hidden = true; }); $('soloNote').hidden = false; $('logTitle').textContent = 'Scanned codes'; $('codeLabel').textContent = 'Or type the 8 characters after T4'; }
let key = null; try { key = localStorage.getItem(KEY); } catch { /* sign in each time */ }
const uk = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o });
const date = (t) => uk({ day: 'numeric', month: 'short' }).format(t);
const time = (t) => uk({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
const londonDay = (t) => uk({ dateStyle: 'short' }).format(t);
const when = (t) => `${date(t)}, ${time(t)}`;
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const what = (k) => { if (k === 'drink') return 'Free drink'; const n = {}; for (const x of String(k).split(',')) n[x] = (n[x] || 0) + 1; return Object.entries(n).map(([x, c]) => (TOPPINGS[x] ? `${TOPPINGS[x]}${c > 1 ? ` ×${c}` : ''}` : '')).filter(Boolean).join(', '); };
const findCode = (s) => { if (solo) { const x = String(s).toUpperCase().match(/(?:^|[^A-Z0-9])(?:T4-?)?([A-Z0-9]{4})[- ]?([A-Z0-9]{4})\s*$/); return x ? `T4-${x[1]}-${x[2]}` : null; } const m = String(s).toUpperCase().match(/T4-?([A-Z0-9]{4})\s*$/) || String(s).toUpperCase().match(/^\s*([A-Z0-9]{4})\s*$/); return m ? `T4-${m[1]}` : null; };

function show(id) {
  for (const s of ['login', 'redeem', 'results']) $(s).hidden = s !== id;
  $('tabs').hidden = id === 'login';
  $('tabRedeem').toggleAttribute('aria-current', id === 'redeem'); $('tabResults').toggleAttribute('aria-current', id === 'results');
  if (id !== 'redeem') closeCamera();
}
function signOut(note = '') { key = null; try { localStorage.removeItem(KEY); } catch { /* fine */ } $('loginNote').textContent = note; show('login'); $('pin').focus(); }
async function ask(msg) { const r = await call({ ...msg, key }); if (r.error === 'signed-out') { signOut('Please sign in again.'); throw new Error('signed-out'); } return r; }

$('login').onsubmit = async (e) => {
  e.preventDefault(); const b = e.submitter || $('login').querySelector('button'); b.disabled = true; $('loginNote').textContent = '';
  try {
    const r = await call({ do: 'login', pin: $('pin').value.trim() });
    if (r.ok) { key = r.key; try { localStorage.setItem(KEY, key); } catch { /* fine */ } $('pin').value = ''; begin(); }
    else $('loginNote').textContent = r.error === 'locked' ? 'Too many wrong tries. Wait 15 minutes.' : 'Wrong PIN. Try again.';
  } catch { $('loginNote').textContent = 'No connection. Check the Wi-Fi and try again.'; }
  b.disabled = false;
};

// ---- camera ----
let stream = null, watching = 0;
function closeCamera() { watching++; stream?.getTracks().forEach((t) => t.stop()); stream = null; $('camera').hidden = true; $('scan').hidden = false; }
async function reader() {
  if ('BarcodeDetector' in window) { try { if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) { const d = new BarcodeDetector({ formats: ['qr_code'] }); return async (v) => (await d.detect(v))[0]?.rawValue; } } catch { /* use the script instead */ } }
  if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '../vendor/jsQR.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  return async (v) => { const side = Math.min(v.videoWidth, v.videoHeight), n = Math.min(520, side); c.width = c.height = n; g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, n, n); return window.jsQR(g.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: 'dontInvert' })?.data; };
}
$('stop').onclick = closeCamera;
$('scan').onclick = async () => {
  $('askNote').textContent = ''; const me = ++watching;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    $('scan').hidden = true; $('camera').hidden = false; $('video').srcObject = stream; await $('video').play();
    const read = await reader();
    while (me === watching) {
      const text = $('video').videoWidth ? await read($('video')).catch(() => null) : null;
      if (text && me === watching) { const code = findCode(text); if (code) { navigator.vibrate?.(60); closeCamera(); check(code); return; } $('askNote').textContent = "That isn't a reward code. Ask for their winning screen."; }
      await new Promise((ok) => setTimeout(ok, 120));
    }
  } catch { closeCamera(); $('askNote').textContent = "The camera isn't available. Allow it in your browser settings, or type the code."; }
};
$('typed').onsubmit = (e) => { e.preventDefault(); const code = findCode($('code').value); if (!code) { $('askNote').textContent = `Type the ${solo ? 8 : 4} characters after T4-.`; return; } $('code').blur(); check(code); };

// ---- answer ----
function answer(cls, title, lines, code) {
  const a = $('answer'); a.className = cls; a.hidden = false; $('ask').hidden = true; a.style.animation = 'none'; void a.offsetWidth; a.style.animation = '';
  a.replaceChildren(el('strong', title)); if (code) a.append(el('div', code, 'code')); for (const l of lines) a.append(el('p', l)); return a;
}
function next(label = 'Next customer') { const b = el('button', label, 'next'); b.onclick = reset; return b; }
function reset() { $('answer').hidden = true; $('ask').hidden = false; $('code').value = ''; $('askNote').textContent = ''; history.replaceState(null, '', location.pathname + location.search); }
function offline(code) { const a = answer('offline', 'No connection', [`Write down ${code} and the topping, give it to them, then enter the code here once you're back online.`]); const b = el('button', 'Try again', 'do'); b.onclick = () => check(code); a.append(b, next()); }
async function check(code) {
  closeCamera(); answer('offline', 'Checking', [], code);
  let r; try { r = await ask({ do: 'check', code }); } catch (e) { if (e.message !== 'signed-out') offline(code); return; }
  render(r, code);
}
function render(r, code) {
  if (r.state === 'used') { answer('used', 'Already used', [`${when(r.used)}${r.topping ? `. ${what(r.topping)}` : ''}`, 'This code has been redeemed, so nothing free this time.'], r.code).append(next()); return; }
  if (r.state === 'new') { first(r); return; }
  if (r.state === 'late') {
    const shown = el('button', `Receipt from ${date(r.won)} shown`, 'next'); shown.onclick = () => receipt(r);
    answer('expired', 'Too late', [`They won on ${date(r.won)} and had to buy their first drink that day.`, `Say: "You can win a new one after ${date(r.expires)}."`], r.code).append(shown, next()); return;
  }
  if (r.state === 'expired') { answer('expired', 'Expired', [`It ran out on ${date(r.expires)}.`], r.code).append(next()); return; }
  if (r.state === 'valid' || r.state === 'peak') { offer(r); return; }
  answer('unknown', 'Not a real code', ['Check the characters and try again.'], r.code || code).append(next('Try another code'));
}
function first(r) {
  const a = answer('first', 'First drink', [`Say: "You'll get your ${toppings(r.count).replace(/^1 /, '')} on your second drink."`, 'They pay for this drink in full today.'], r.code), go = el('button', 'Drink paid. Start reward', 'do');
  go.onclick = async () => {
    go.disabled = true; let d; try { d = await ask({ do: 'start', code: r.code }); } catch (e) { if (e.message !== 'signed-out') offline(r.code); return; }
    if (d.error === 'not-saved') { notSaved(r.code); return; }
    if (d.state !== 'started') { render(d, r.code); return; }
    navigator.vibrate?.(60); answer('redeemed', 'Reward started', [`Say: "You get ${toppings(d.count).replace(/^1 /, 'your ')} on your second drink${d.count > 1 ? ', if it’s a large' : ''}. Use ${d.count > 1 ? 'them' : 'it'} by ${date(d.expires)}."`], d.code).append(next());
  };
  const had = el('button', 'Already had one? Receipt shown', 'next');
  had.onclick = () => receipt(r);
  a.append(go, had, next('Cancel'));
}
// The app can't tell receipts apart, so a marker pen stops one being shown twice with different codes.
function receipt(r) {
  const a = answer('first', 'Check the receipt', [`It must be a paper receipt from ${r.state === 'late' ? date(r.won) : 'earlier today'}, not for the drink they are paying for now.`, 'Write USED across it in marker.'], r.code), go = el('button', 'I wrote USED on it', 'do'), back = el('button', 'It already says USED', 'next');
  go.onclick = async () => {
    go.disabled = true; let d; try { d = await ask({ do: 'start', code: r.code, receipt: true }); } catch (e) { if (e.message !== 'signed-out') offline(r.code); return; }
    if (d.error === 'not-saved') notSaved(r.code); else check(r.code);
  };
  back.onclick = () => render(r, r.code); a.append(go, back, next('Cancel'));
}
const notSaved = (code) => answer('offline', 'Not saved', ['This phone is blocking storage. Turn off private browsing, then scan again.'], code).append(next());
function offer(r) {
  let max = r.count || 1; const all = max, peak = r.state === 'peak', drink = r.kind === 'drink', won = r.started ? (r.receipt ? 'Receipt shown for their first drink' : `First drink bought ${londonDay(r.started) === londonDay(r.now) ? `today at ${time(r.started)}` : date(r.started)}`) : `Won ${when(r.won)}`;
  const a = answer(r.state, peak ? 'Not at this time' : drink ? 'Valid' : `Valid: ${max} topping${max > 1 ? 's' : ''}`, [peak ? `${drink ? 'Free drink' : toppings(max)}. Rewards work from 12 to 2pm and after 4pm.` : drink ? 'One free drink' : 'Free on their second drink. It must be a separate drink they pay for now.', won], r.code);
  const verb = peak ? 'Drink paid. Redeem anyway' : 'Drink paid. Redeem', go = el('button', drink ? verb : max > 1 ? `Choose up to ${max}` : 'Choose their topping', 'do'); let picks = []; go.disabled = !drink;
  if (!drink) {
    const t = el('div', null, 'tops');
    if (all > 1) { // more than one topping needs a large drink
      const s = el('div', null, 'size'); for (const [name, n] of [['Regular: 1', 1], [`Large: ${all}`, all]]) { const b = el('button', name); b.type = 'button'; b.setAttribute('aria-pressed', String(n === all)); b.onclick = () => { max = n; picks = picks.slice(0, n); for (const x of s.children) x.setAttribute('aria-pressed', String(x === b)); paint(); }; s.append(b); } a.append(s);
    }
    for (const [k, name] of Object.entries(TOPPINGS)) { const b = el('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.dataset.k = k; b.append(el('i', null, `it ${k}`), el('span', name)); b.onclick = () => { if (picks.length < max) picks.push(k); else if (max === 1) picks = [k]; else if (picks.includes(k)) picks.splice(picks.lastIndexOf(k), 1); paint(); }; t.append(b); }
    const paint = () => { for (const b of t.children) { const c = picks.filter((k) => k === b.dataset.k).length; b.setAttribute('aria-pressed', String(c > 0)); b.lastChild.textContent = `${TOPPINGS[b.dataset.k]}${c > 1 ? ` ×${c}` : ''}`; } go.disabled = !picks.length; go.textContent = !picks.length ? `Choose up to ${max}` : max === 1 ? verb : `${verb} ${picks.length} of ${max}`; };
    a.append(t); }
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Redeeming';
    let d; try { d = await ask({ do: 'redeem', code: r.code, toppings: picks, anyway: peak }); } catch (e) { if (e.message !== 'signed-out') offline(r.code); return; }
    if (d.error === 'not-saved') { notSaved(r.code); return; }
    if (d.state !== 'redeemed') { render(d, r.code); return; }
    navigator.vibrate?.([40, 40, 90]);
    answer('redeemed', 'Redeemed', [drink ? 'Give them one free drink.' : `Add free: ${what(d.topping).toLowerCase()}.`, `${when(d.used)}. This code can't be used again.`], d.code).append(next());
  };
  a.append(go, next('Cancel'));
}

// ---- results ----
let latest = null;
async function results() {
  show('results'); $('goalNote').textContent = '';
  let r; try { r = await ask({ do: 'log' }); } catch (e) { if (e.message !== 'signed-out') $('goalNote').textContent = 'No connection. Showing the last results.'; return; }
  latest = r;
  const since = r.now - 7 * 864e5, recent = r.days.filter((d) => Date.parse(`${d.day}T23:59:59Z`) > since), sum = (f) => recent.reduce((s, d) => s + (d[f] || 0), 0), plays = sum('plays');
  const share = (f) => (plays ? `${sum(f)} (${Math.round((sum(f) / plays) * 100)}%)` : '0');
  const used = r.rows.filter((x) => x.used > since), by = {}; for (const x of used) for (const k of x.topping.split(',')) by[k] = (by[k] || 0) + 1;
  const early = used.filter((x) => Number(uk({ hour: '2-digit', hourCycle: 'h23' }).format(x.used)) < 14).length;
  const began = r.rows.filter((x) => x.started > since).length;
  const pairs = [...(solo ? [['First drinks bought', began]] : [['Rounds played', plays], ['Reached Medium', share('medium')], ['Reached Hard', share('hard')], ['Reached Legendary', share('legendary')], ['Codes won', sum('codes')]]), ['Came back and redeemed', used.length], ['Redeemed before 2pm', early], ['Redeemed after 2pm', used.length - early], ...Object.entries(by).map(([k, v]) => [`${what(k)} given`, v])];
  $('sums').replaceChildren(...pairs.flatMap(([k, v]) => [el('dt', k), el('dd', String(v))]));
  for (const k of ['medium', 'hard', 'legendary']) $('goals').elements[k].value = r.targets[k];
  $('rows').replaceChildren(...table(r).slice(0, 100).map((c) => { const tr = el('tr'); c.forEach((v) => tr.append(el('td', v))); return tr; }));
}
const table = (r) => r.rows.map((x) => [x.code, x.dayOnly ? date(x.won) : when(x.won), x.receipt ? 'Receipt shown' : x.started ? when(x.started) : '', x.used ? (x.early ? 'Used, outside hours' : 'Used') : x.expires < r.now ? 'Expired' : x.started ? 'Started' : 'Unused', x.used ? when(x.used) : '', x.used ? what(x.topping) : '']);
$('csv').onclick = () => { if (!latest) return; const lines = [['Code', 'Won', 'First drink', 'Status', 'Redeemed', 'Topping'], ...table(latest)].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')); const a = el('a'); a.href = URL.createObjectURL(new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv' })); a.download = `pearl-drop-log-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$('goals').onsubmit = async (e) => { e.preventDefault(); const f = $('goals').elements, targets = Object.fromEntries(['medium', 'hard', 'legendary'].map((k) => [k, Number(f[k].value.replace(/[^\d]/g, ''))])); try { const r = await ask({ do: 'targets', targets }); $('goalNote').textContent = r.ok ? 'Saved. New rounds use these targets.' : 'Each target must be higher than the one before.'; } catch { $('goalNote').textContent = 'No connection, so nothing was saved.'; } };
$('tabRedeem').onclick = () => { show('redeem'); reset(); }; $('tabResults').onclick = results; $('out').onclick = () => signOut();

function begin() { show('redeem'); const code = findCode(decodeURIComponent(location.hash.slice(1))); if (code) check(code); else reset(); }
addEventListener('hashchange', () => { if ((key || solo) && location.hash.length > 1) begin(); });
if (key || solo) begin(); else signOut();
