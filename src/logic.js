import { CITIES } from "./cities.js";

export const RACE = 150;            // délka letu v sekundách
export const SPEED = 1500;          // km za sekundu
export const BULLSEYE = 150;        // do téhle vzdálenosti (km) jsou plné body
export const REACH = 500;           // dál už dopis nikdo nepřevezme
export const VALUE = [0, 100, 200, 300];
export const EXPRESS_POINTS = 500;
export const EXPRESS_AT = [25, 65, 105];
export const EXPRESS_LASTS = 28;
export const MAX_LAT = 78;
export const MAX_RUNS = 5;          // kolik letů se vejde do odkazu s výzvou
const RAD = Math.PI / 180, EARTH = 6371;
const LETTERS = "ABCDEFGHJKLMNPRSTUVXYZ";

function random(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const newCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");
export const parseCode = s => {
  const c = String(s).toUpperCase().replace(/[^A-Z]/g, "");
  return c.length === 4 && [...c].every(x => LETTERS.includes(x)) ? c : null;
};

// Stejný kód dá všem stejné dopisy ve stejném pořadí
export function deckFor(code) {
  const rnd = random(code), all = CITIES.map((_, i) => i);
  const pool = d => shuffled(all.filter(i => CITIES[i][4] === d), rnd);
  const pools = [null, pool(1), pool(2), pool(3)];
  const express = pools[1].splice(-EXPRESS_AT.length);
  const pattern = [1, 1, 2, 1, 2, 3], deck = [];
  while (pools[1].length + pools[2].length + pools[3].length) {
    const d = pattern[deck.length % pattern.length];
    deck.push([d, 1, 2, 3].map(x => pools[x]).find(p => p.length).pop());
  }
  return { deck, express };
}

export function distance([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}
// Směr k cíli po nejkratší trase, 0 = východ, π/2 = sever
export function bearing([lon1, lat1], [lon2, lat2]) {
  const dl = (lon2 - lon1) * RAD, a = lat1 * RAD, b = lat2 * RAD;
  return Math.atan2(Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl), Math.sin(dl) * Math.cos(b));
}
export const wrap = lon => ((lon + 180) % 360 + 360) % 360 - 180;

// Proudění fouká podle skutečnosti: v mírných šířkách na východ, v tropech na západ
export function wind(lat) {
  const a = Math.abs(lat), bump = (c, w) => Math.max(0, 1 - ((a - c) / w) ** 2);
  return 500 * bump(48, 14) - 400 * bump(14, 12);
}
export function move([lon, lat], vx, vy, dt) {
  const speed = Math.hypot(vx, vy) / SPEED;
  const x = vx + wind(lat) * Math.min(1, speed * 1.5);
  const next = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat + vy * dt / EARTH / RAD));
  return [wrap(lon + x * dt / EARTH / RAD / Math.cos(lat * RAD)), next];
}

export const coords = i => [CITIES[i][3], CITIES[i][2]];
export const accuracy = km => (km <= BULLSEYE ? 1 : km > REACH ? 0 : 1 - 0.5 * (km - BULLSEYE) / (REACH - BULLSEYE));
export const multiplier = streak => 1 + 0.1 * Math.min(5, streak);
// value = hodnota dopisu, streak = kolik doručení bez chyby předcházelo
export const points = (value, km, streak, hinted) =>
  Math.round(value * accuracy(km) * multiplier(streak) * (hinted ? 0.5 : 1) / 5) * 5;
export const totalAt = (events, t = Infinity) => events.reduce((s, [at, p]) => (at <= t ? s + p : s), 0);

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const two = n => B64[n >> 6] + B64[n & 63];
const packTrace = tr => tr.map(([lon, lat]) =>
  two(Math.round((wrap(lon) + 180) / 360 * 4095)) + two(Math.round((lat + 90) / 180 * 4095))).join("");
function unpackTrace(s) {
  const n = i => B64.indexOf(s[i]) * 64 + B64.indexOf(s[i + 1]), out = [];
  for (let i = 0; i + 3 < s.length; i += 4) out.push([n(i) / 4095 * 360 - 180, n(i + 2) / 4095 * 180 - 90]);
  return out;
}
const toB64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)));

export const cleanName = s => String(s ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 14) || "Holub";
// run = {name, events: [[sekunda, body]], trace: [[lon, lat] po sekundách]}
export function cleanRun(r) {
  const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  if (!r || !Array.isArray(r.events) || !Array.isArray(r.trace)) return null;
  if (r.events.length > 200 || r.trace.length > RACE + 5) return null;
  if (!r.events.every(e => Array.isArray(e) && num(e[0], 0, RACE + 1) && num(e[1], 0, 1000))) return null;
  if (!r.trace.every(p => Array.isArray(p) && num(p[0], -181, 181) && num(p[1], -91, 91))) return null;
  return { name: cleanName(r.name), events: r.events.map(e => [e[0], e[1]]), trace: r.trace.map(p => [p[0], p[1]]) };
}
export function packChallenge(code, runs) {
  const best = [...runs].sort((a, b) => totalAt(b.events) - totalAt(a.events)).slice(0, MAX_RUNS);
  return [code, ...best.map(r =>
    toB64(JSON.stringify([r.name, r.events.map(([t, p]) => [Math.round(t * 10), p])])) + "~" + packTrace(r.trace))].join(".");
}
// Vrátí {code, runs} nebo null, když je odkaz poškozený
export function unpackChallenge(text) {
  try {
    const [c, ...parts] = text.split(".");
    const code = parseCode(c);
    if (!code || !parts.length || parts.length > MAX_RUNS) return null;
    const runs = parts.map(p => {
      const [head, trace] = p.split("~");
      const [name, events] = JSON.parse(fromB64(head));
      return cleanRun({ name, events: events.map(([t, x]) => [t / 10, x]), trace: unpackTrace(trace) });
    });
    return runs.every(Boolean) ? { code, runs } : null;
  } catch { return null; }
}
export function traceAt(trace, t) {
  if (!trace.length) return null;
  const i = Math.min(trace.length - 1, Math.max(0, Math.floor(t))), a = trace[i], b = trace[i + 1] ?? a, f = Math.min(1, t - i);
  return [wrap(a[0] + wrap(b[0] - a[0]) * f), a[1] + (b[1] - a[1]) * f];
}
