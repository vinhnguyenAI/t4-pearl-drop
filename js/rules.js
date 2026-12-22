// Pearl Drop rules. Runs in the game AND on the server, so the server can work out
// the score itself instead of trusting the phone. No browser or Google APIs in here.

export const ROUND = 30;          // seconds
export const WEEK_MS = 7 * 864e5; // reward lifetime, and the gap between rewards on one phone
export const CUP_HALF = 0.135;    // half the cup mouth, as a share of the play area width

export const DEFAULT_TARGETS = { medium: 650, hard: 1200, legendary: 1600 };

export const PRIZE = { medium: 1, hard: 2, legendary: 3 }; // free toppings for each level
export const toppings = (n) => `${n} free topping${n === 1 ? '' : 's'}`;
export const goodPicks = (list, n) => Array.isArray(list) && list.length >= 1 && list.length <= n && list.every((k) => Object.hasOwn(TOPPINGS, k));

export const GOOD = { pearl: 10, topping: 15, gold: 50 };
export const WRONG = -20;
export const STEPS = [[30, 4], [18, 3], [8, 2]]; // catches in a row -> multiplier

export const TOPPINGS = {
  pearl: 'Black pearls',
  grass: 'Grass jelly',
  pudding: 'Pudding',
  greentea: 'Green tea jelly',
};

// Real drinks from the T4 menu. `want` is what belongs in the cup.
export const ORDERS = [
  { drink: 'Pearl Milk Tea', tea: 'milk', want: ['pearl', 'grass'], note: 'less ice, 50% sugar' },
  { drink: 'French Pudding Milk Tea', tea: 'milk', want: ['pearl', 'pudding'], note: 'regular ice, 30% sugar' },
  { drink: 'Fresh Taro Milk Tea', tea: 'taro', want: ['pearl', 'grass'], note: 'less ice, 100% sugar' },
  { drink: 'Matcha Latte', tea: 'matcha', want: ['pearl', 'pudding'], note: 'regular ice, 50% sugar' },
  { drink: 'Jasmine Green Milk Tea', tea: 'milk', want: ['pearl', 'greentea'], note: 'no ice, 50% sugar' },
];

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;

export const orderFor = (seed) => ORDERS[Math.floor(rng(seed ^ 0x51f15e)() * ORDERS.length)];

// Everything that will fall in a round, in the order it reaches the cup.
export function schedule(seed) {
  const r = rng(seed);
  const order = orderFor(seed);
  const extra = order.want.filter((k) => k !== 'pearl');
  const strangers = Object.keys(TOPPINGS).filter((k) => !order.want.includes(k));
  const goldAt = [mix(11, 16, r()), mix(21, 26, r())];
  const items = [];
  let land = 1.9;
  let lastX = 0.5;
  let lastLand = 0;
  // Running totals keep the mix the same every round, so no one gets a luckier pattern.
  let dueWrong = 0.2 + 0.3 * r();
  let dueExtra = 0.5 * r();
  while (land < ROUND - 0.15) {
    const p = land / ROUND;
    // First 10 seconds gentle, then quicker, with more that doesn't belong.
    const pWrong = land < 5 ? 0 : land < 10 ? 0.12 : land < 20 ? 0.28 : 0.4;
    const fall = mix(2.35, 1.3, p) * mix(0.94, 1.06, r());
    let kind;
    let good = true;
    if (goldAt.length && land >= goldAt[0]) {
      goldAt.shift();
      kind = 'gold';
    } else if ((dueWrong += pWrong) >= 1) {
      dueWrong -= 1;
      good = false;
      // Off-menu things first. Toppings from someone else's order only once you're warmed up.
      const pool = land < 12 ? ['chicken', 'chilli'] : ['chicken', 'chilli', ...strangers];
      kind = pool[Math.floor(r() * pool.length)];
    } else {
      kind = 'pearl';
      if ((dueExtra += 0.32) >= 1) {
        dueExtra -= 1;
        kind = extra[Math.floor(r() * extra.length)];
      }
    }
    let x;
    if (good) {
      // Always reachable from the last thing worth catching.
      const reach = Math.min(0.62, 0.95 * (land - lastLand));
      x = clamp(lastX + (r() * 2 - 1) * reach, 0.1, 0.9);
      if (Math.abs(x - lastX) < 0.06) x = clamp(lastX + (lastX > 0.5 ? -0.16 : 0.16), 0.1, 0.9);
      lastX = x;
      lastLand = land;
    } else {
      // Fall beside the action, far enough that a careful player can dodge.
      const side = r() < 0.5 ? -1 : 1;
      x = lastX + side * mix(0.3, 0.46, r());
      if (x < 0.1 || x > 0.9) x = lastX - side * mix(0.3, 0.46, r());
      x = clamp(x, 0.1, 0.9);
    }
    items.push({ id: items.length, kind, good, x, land, fall, spin: r() * 2 - 1 });
    land += mix(0.66, 0.33, Math.pow(p, 0.8)) * mix(0.92, 1.08, r());
  }
  return items;
}

export const multiplier = (streak) => (STEPS.find(([n]) => streak >= n) || [0, 1])[1];

export const worth = (item) =>
  !item.good ? WRONG : item.kind === 'gold' ? GOOD.gold : item.kind === 'pearl' ? GOOD.pearl : GOOD.topping;

export function apply(state, item) {
  if (!item.good) {
    return { score: Math.max(0, state.score + WRONG), streak: 0, best: state.best, delta: WRONG };
  }
  const streak = state.streak + 1;
  const delta = worth(item) * multiplier(streak);
  return { score: state.score + delta, streak, best: Math.max(state.best, streak), delta };
}

export const START = { score: 0, streak: 0, best: 0, delta: 0 };

// Score a finished round from the ids that landed in the cup. Returns null if the list can't be real.
export function scoreRound(seed, caught) {
  const items = schedule(seed);
  if (!Array.isArray(caught) || caught.length > items.length) return null;
  let state = START;
  let prev = -1;
  for (const id of caught) {
    if (!Number.isInteger(id) || id <= prev || id >= items.length) return null;
    prev = id;
    state = apply(state, items[id]);
  }
  return state;
}

export function tierFor(score, targets) {
  if (score >= targets.legendary) return 'legendary';
  if (score >= targets.hard) return 'hard';
  if (score >= targets.medium) return 'medium';
  return null;
}

// Nicknames are picked from lists: nothing rude can reach the board and no personal data is stored.
export const NICK_A = ['Canal', 'Parkway', 'Market', 'Velvet', 'Neon', 'Lock', 'Midnight', 'Brown Sugar', 'Taro', 'Matcha', 'Golden', 'Punk', 'Stables', 'Roundhouse', 'Jelly', 'Chewy', 'Electric', 'Regent', 'Oolong', 'Jasmine'];
export const NICK_B = ['Fox', 'Pigeon', 'Heron', 'Drummer', 'Otter', 'Rocker', 'Pearl', 'Skater', 'Swan', 'Sipper', 'Tiger', 'Dancer', 'Magpie', 'Boater', 'Straw', 'Rebel', 'Busker', 'Panda', 'Comet', 'Legend'];
export const nickname = ([a, b]) => `${NICK_A[a]} ${NICK_B[b]}`;
export const validNick = (n) => Array.isArray(n) && n.length === 2 && Number.isInteger(n[0]) && Number.isInteger(n[1]) && !!NICK_A[n[0]] && !!NICK_B[n[1]];

// Rewards work 12-2pm and from 4pm. `hour` is London time.
export const OFFPEAK = 'from 12 to 2pm or after 4pm';
export const isOffPeak = (hour) => (hour >= 12 && hour < 14) || hour >= 16;
