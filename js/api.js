import { API_URL } from './config.js';
const url = () => (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('api')) || API_URL;
export async function call(message, { tries = 2, wait = 15000 } = {}) {
  if (!url()) return (await import('./pocket.js')).pocket(message);
  for (let n = 1; ; n++) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), wait);
    try {
      // Plain text keeps this a simple request, which Apps Script needs.
      const r = await fetch(url(), { method: 'POST', body: JSON.stringify(message), headers: { 'Content-Type': 'text/plain' }, signal: stop.signal, credentials: 'omit' });
      return await r.json();
    } catch (e) {
      if (n >= tries) throw e;
      await new Promise((ok) => setTimeout(ok, 700 * n));
    } finally { clearTimeout(timer); }
  }
}
