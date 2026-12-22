import { CITIES } from "./cities.js";
import {
  RACE, SPEED, REACH, BULLSEYE, VALUE, EXPRESS_AT, EXPRESS_LASTS, EXPRESS_POINTS, newCode, parseCode, deckFor,
  distance, move, coords, accuracy, points, multiplier, totalAt, cleanName, packChallenge, unpackChallenge, traceAt, wrap,
} from "./logic.js";
import { createGlobe, COLORS } from "./globe.js";
import { hostRoom, joinRoom } from "./net.js";

const $ = s => document.querySelector(s);
const globe = createGlobe($("#globe")), panel = $("#panel"), HOME = coords(0);
const fmt = n => Math.round(n).toLocaleString("cs-CZ");
const plural = (n, a, b, c) => `${fmt(n)} ${n === 1 ? a : n >= 2 && n <= 4 ? b : c}`;
const store = {
  get: k => { try { return localStorage.getItem("holubi-posta." + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem("holubi-posta." + k, v); } catch { /* soukromý režim */ } },
};

// Bezpečné skládání stránky: texty (i jména z odkazů) se vkládají jen jako text
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const button = (text, onclick, cls = "") => h("button", { type: "button", class: cls, onclick }, text);

let phase = "home", race = null, room = null, roster = [], challenge = null, live = null, note = "";
let muted = store.get("muted") === "1", audio = null;
let myName = store.get("name") ?? "";

function setPhase(p) {
  phase = p;
  document.body.dataset.phase = p;
  panel.hidden = p === "count" || p === "fly";
  $("#hud").hidden = !panel.hidden;
}
function show(...kids) { panel.replaceChildren(h("div", { class: "sheet" }, ...kids)); panel.scrollTop = 0; }

/* ---------- zvuk ---------- */
function beep(notes, type = "triangle") {
  if (muted) return;
  try {
    audio ??= new AudioContext();
    audio.resume();
    notes.forEach(([f, at, len]) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
    });
  } catch { /* bez zvuku */ }
}

/* ---------- úvod ---------- */
function nameField() {
  return h("label", { class: "field" }, "Jméno holuba",
    h("input", { id: "name", maxlength: 14, autocomplete: "nickname", placeholder: "Třeba Ferda", value: myName, oninput: e => { myName = e.target.value; store.set("name", myName); } }));
}
function home() {
  room?.close(); room = null; live = null; race = null;
  setPhase("home");
  const best = +store.get("best") || 0;
  const rivals = challenge && [...challenge.runs].sort((a, b) => totalAt(b.events) - totalAt(a.events));
  show(
    h("h1", {}, "Holubí pošta"),
    rivals
      ? h("div", { class: "dare" },
        h("p", { class: "big" }, `${rivals[0].name} tě vyzývá na závod.`),
        h("ol", {}, rivals.map(r => h("li", {}, h("span", {}, r.name), h("b", {}, fmt(totalAt(r.events)))))),
        h("p", {}, "Poneseš stejné dopisy a soupeři poletí vedle tebe."))
      : h("p", { class: "big" }, "Leť nad mapou beze jmen a doruč co nejvíc dopisů, než vyprší čas."),
    note && h("p", { class: "note", role: "alert" }, note),
    nameField(),
    rivals
      ? h("div", { class: "row" }, button("Přijmout výzvu", () => begin(challenge.code, challenge.runs), "main"), button("Hrát něco jiného", () => { challenge = null; history.replaceState(null, "", location.pathname + location.search); home(); }))
      : [
        h("div", { class: "row" }, button("Letět sólo", () => begin(newCode()), "main"), button("Založit závod", createRoom)),
        h("form", { class: "join", onsubmit: e => { e.preventDefault(); join($("#code").value); } },
          h("label", { class: "field" }, "Kód závodu od kámoše",
            h("input", { id: "code", maxlength: 6, autocomplete: "off", autocapitalize: "characters", placeholder: "ABCD" })),
          h("button", { type: "submit" }, "Připojit se")),
      ],
    h("ul", { class: "how" },
      h("li", {}, h("b", {}, "Leť. "), "Myší, šipkami, nebo tažením prstu. Čím dál od holuba, tím rychleji."),
      h("li", {}, h("b", {}, "Shoď dopis. "), `Klikni, zmáčkni mezerník nebo tlačítko. Do ${BULLSEYE} km jsou plné body, do ${REACH} km část.`),
      h("li", {}, h("b", {}, "Nevíš kudy? "), "Klepni na obálku a ukáže se šipka. Dopis pak má poloviční cenu."),
      h("li", {}, h("b", {}, "Využij vítr. "), "V mírných šířkách žene na východ, v tropech na západ.")),
    best > 0 && h("p", { class: "best" }, `Tvůj rekord: ${plural(best, "bod", "body", "bodů")}`));
  note = "";
}

/* ---------- živý závod ---------- */
const handlers = {
  open(code) { live = { code }; lobby(); },
  lobby(players) { roster = players; if (phase === "lobby") lobby(); },
  start(code) { begin(code, [], roster.filter(p => p.id !== room.id)); },
  pos(id, p) {
    const o = race?.others.find(x => x.id === id);
    if (o) { o.pos ??= [p.lon, p.lat]; o.goal = [p.lon, p.lat]; o.angle = p.a; o.score = p.score; }
  },
  express(i, id) {
    if (!race || !race.live) return;
    race.taken[i] = true;
    if (id === room.id) award(race.express[i], race.claim ?? 0, true);
    else say(`${roster.find(p => p.id === id)?.name ?? "Soupeř"} doručil expres`, "bad");
    cards();
  },
  gone(id) { if (race) race.others = race.others.filter(o => o.id !== id); },
  results(runs, waiting) { if (race) { race.runs = runs; race.waiting = waiting; if (phase === "results") results(); } },
  error(text) {
    room = null; live = null;
    if (phase === "count" || phase === "fly") { race.live = false; race.others = []; say(text, "bad"); }
    else if (phase === "results") { race.live = false; race.waiting = 0; results(); }
    else { note = text; home(); }
  },
};
function connecting(text) {
  setPhase("lobby");
  show(h("h1", {}, "Holubí pošta"), h("p", { class: "big", role: "status" }, text), h("div", { class: "row" }, button("Zrušit", home)));
}
function createRoom() { connecting("Zakládám závod…"); room = hostRoom(cleanName(myName), handlers); }
function join(text) {
  const code = parseCode(text);
  if (!code) { note = "Kód závodu má čtyři písmena."; return home(); }
  connecting("Připojuji se k závodu…");
  room = joinRoom(code, cleanName(myName), handlers);
}
function lobby() {
  if (!live) return;
  setPhase("lobby");
  const url = location.href.split("#")[0] + "#zavod=" + live.code;
  show(
    h("h1", {}, "Závod"),
    h("p", { class: "code", "aria-label": "Kód závodu" }, live.code),
    room.host && h("div", { class: "row" }, shareButton("Pozvat kámoše", url, "Poleť se mnou závod v Holubí poště!")),
    h("h2", {}, "Na startu"),
    h("ul", { class: "roster" }, roster.map(p => h("li", {}, p.name, p.id === room.id && h("span", {}, " (ty)")))),
    room.host
      ? h("p", {}, roster.length < 2 ? "Počkej, až se připojí aspoň jeden kámoš. Tuhle stránku nech otevřenou." : "Až budou všichni, odstartuj.")
      : h("p", {}, "Čeká se, až hostitel odstartuje."),
    h("div", { class: "row" },
      room.host && h("button", { type: "button", class: "main", disabled: roster.length < 2, onclick: () => room.start(newCode()) }, "Odstartovat"),
      button("Odejít", home)));
}
function shareButton(text, url, message, cls = "") {
  return button(text, async e => {
    const b = e.currentTarget;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ text: message, url }); return; } catch (err) { if (err.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(`${message} ${url}`); b.textContent = "Odkaz zkopírován"; }
    catch { b.after(h("input", { class: "link", readonly: true, value: url, "aria-label": "Odkaz" })); b.nextSibling.select(); }
  }, cls);
}

/* ---------- let ---------- */
function begin(code, ghosts = [], rivals = []) {
  document.activeElement?.blur();
  const { deck, express } = deckFor(code);
  race = {
    code, deck, express, next: 3, ghosts, live: rivals.length > 0,
    hand: deck.slice(0, 3).map(i => ({ i, hint: false })), exHint: false, taken: {}, claim: 0,
    pos: [...HOME], v: [0, 0], angle: Math.PI / 2, streak: 0, dizzy: 0, events: [], log: [], trace: [], pins: [{ i: 0 }], count: 4,
    start: performance.now() + 4000, runs: [], waiting: 0, sent: 0,
    others: rivals.length
      ? rivals.map((p, k) => ({ id: p.id, name: p.name, color: COLORS[1 + k % 7], pos: null, angle: 0, score: 0 }))
      : ghosts.map((g, k) => ({ name: g.name, color: COLORS[1 + k % 7], ghost: true, run: g, pos: null, angle: 0, score: 0 })),
  };
  setPhase("count");
  steer.touch = null; steer.mouse = null; keys.clear();
  $("#toast").textContent = "";
  $("#clock").textContent = clock(RACE);
  cards(); board();
}
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const now = () => (performance.now() - race.start) / 1000;
const activeExpress = t => EXPRESS_AT.findIndex((at, k) => t >= at && t < at + EXPRESS_LASTS && !race.taken[k]);

function say(text, kind = "") {
  const t = $("#toast");
  t.replaceChildren(h("span", { class: kind }, text));
}
function award(i, km, isExpress) {
  const slot = race.hand.find(c => c.i === i);
  const p = isExpress ? Math.round(EXPRESS_POINTS * accuracy(km) * (race.exHint ? 0.5 : 1) / 5) * 5 : points(VALUE[CITIES[i][4]], km, race.streak, slot.hint);
  race.events.push([Math.min(RACE, Math.max(0, now())), p]);
  race.log.push({ i, km, p });
  race.streak++;
  race.pins.push({ i });
  if (!isExpress) race.hand[race.hand.indexOf(slot)] = { i: race.deck[race.next++ % race.deck.length], hint: false };
  say(`${km <= BULLSEYE ? "Přímo do schránky" : `Vedle o ${fmt(km)} km`} +${p}`, "good");
  beep(km <= BULLSEYE ? [[660, 0, 0.12], [990, 0.1, 0.25]] : [[660, 0, 0.18]]);
  cards(); board();
}
function drop() {
  if (phase !== "fly") return;
  const t = now();
  if (t < race.dizzy) return;
  const targets = race.hand.map((c, k) => ({ c, k })).filter(x => !(x.c.from > t)).map(x => ({ i: x.c.i, k: x.k }));
  const ex = activeExpress(t);
  if (ex >= 0 && race.claimed !== ex) targets.push({ i: race.express[ex], ex });
  for (const x of targets) x.km = distance(race.pos, coords(x.i));
  const hit = targets.sort((a, b) => a.km - b.km)[0];
  if (!hit || hit.km > REACH) {
    race.streak = 0; race.dizzy = t + 1.5;
    say("Tady dopis nikdo nečeká", "bad"); beep([[180, 0, 0.3]], "square"); cards();
    return;
  }
  if (hit.ex === undefined) return award(hit.i, hit.km, false);
  race.claim = hit.km;
  if (race.live) { race.claimed = hit.ex; room?.express(hit.ex); }
  else { race.taken[hit.ex] = true; award(hit.i, hit.km, true); }
}
function hint(k) {
  if (phase !== "fly" && phase !== "count") return;
  if (k === "ex") race.exHint = true;
  else if (race.hand[k] && !(race.hand[k].from > now())) race.hand[k].hint = true;
  cards();
}
function swap(k) {
  if (phase !== "fly" || race.hand[k].from > now()) return;
  race.hand[k] = { i: race.deck[race.next++ % race.deck.length], hint: false, from: now() + 4 };
  race.streak = 0;
  cards();
}
function envelope(i, value, hinted, onhint, onswap, key, cls = "") {
  const [city, country, , , , who] = CITIES[i];
  return h("div", { class: "envelope " + cls },
    h("button", { type: "button", class: "address", title: `Ukázat směr za polovinu bodů (${key})`, onclick: e => { onhint(); e.currentTarget.blur(); } },
      h("span", { class: "who" }, who), h("span", { class: "city" }, city), h("span", { class: "country" }, country)),
    h("span", { class: "stamp" + (hinted ? " half" : "") }, fmt(hinted ? value / 2 : value)),
    onswap && h("button", { type: "button", class: "swap", "aria-label": `Vyměnit dopis: ${city}`, title: "Vyměnit dopis, nový přijde za 4 sekundy", onclick: onswap }, "×"));
}
function cards() {
  const t = now(), ex = activeExpress(t);
  if (ex !== race.shownEx) { race.shownEx = ex; race.exHint = false; }
  $("#cards").replaceChildren(...race.hand.map((c, k) => c.from > t
    ? h("div", { class: "envelope empty" }, "Nový dopis je na cestě")
    : envelope(c.i, VALUE[CITIES[c.i][4]], c.hint, () => hint(k), () => swap(k), k + 1)));
  $("#express").replaceChildren(...(ex >= 0 ? [envelope(race.express[ex], EXPRESS_POINTS, race.exHint, () => hint("ex"), null, 4, "red")] : []));
  $("#streak").textContent = race.streak ? `Série ${race.streak}, body ×${multiplier(race.streak).toLocaleString("cs-CZ")}` : "";
}
function board() {
  const mine = totalAt(race.events);
  $("#score").textContent = fmt(mine);
  const list = [{ name: cleanName(myName), score: mine, me: true, color: COLORS[0] }, ...race.others].sort((a, b) => b.score - a.score);
  $("#board").hidden = list.length < 2;
  $("#board").replaceChildren(...list.map(p => h("li", { class: p.me ? "me" : "" }, h("i", { style: `background:${p.color}` }), h("span", {}, p.name), h("b", {}, fmt(p.score)))));
}
function finish() {
  if (phase !== "fly") return;
  while (race.trace.length <= RACE) race.trace.push([...race.pos]);
  const run = race.run = { name: cleanName(myName), events: race.events, trace: race.trace };
  const total = totalAt(run.events), best = +store.get("best") || 0;
  race.record = total > best;
  if (race.record) store.set("best", total);
  beep([[523, 0, 0.15], [659, 0.14, 0.15], [784, 0.28, 0.4]]);
  race.pins.push(...race.hand.filter(c => !race.pins.some(p => p.i === c.i)).map(c => ({ i: c.i, missed: true })));
  setPhase("results");
  if (race.live && room) { race.myId = room.id; race.waiting = race.others.length; room.done(run); }
  results();
}

/* ---------- výsledky ---------- */
function results() {
  const mine = { ...race.run, me: true };
  const rivals = race.live || race.runs.length ? race.runs.filter(r => r.id !== race.myId) : race.ghosts;
  const all = [mine, ...rivals].map(r => ({ ...r, total: totalAt(r.events) })).sort((a, b) => b.total - a.total);
  const place = all.findIndex(r => r.me), my = all[place];
  const verdict = all.length < 2 ? plural(my.total, "bod", "body", "bodů")
    : all[0].total === all[1].total && place < 2 ? "Remíza!"
    : place === 0 ? "Vyhráváš!" : `${place + 1}. místo, vede ${all[0].name}`;
  const url = location.href.split("#")[0] + "#vyzva=" + packChallenge(race.code, all);
  show(
    h("h1", {}, verdict),
    all.length > 1 && h("ol", { class: "ranking" }, all.map(r => h("li", { class: r.me ? "me" : "" }, h("span", {}, r.name), h("b", {}, fmt(r.total))))),
    race.waiting > 0 && h("p", { role: "status" }, `Ještě letí: ${plural(race.waiting, "holub", "holubi", "holubů")}.`),
    race.record && h("p", { class: "best" }, "Nový osobní rekord!"),
    h("div", { class: "row" },
      room
        ? [room.host && h("button", { type: "button", class: "main", disabled: race.waiting > 0 || roster.length < 2, onclick: () => room.start(newCode()) }, "Další závod"),
          !room.host && h("p", {}, "Další závod spouští hostitel.")]
        : button("Letět znovu", () => { challenge = null; begin(newCode()); }, "main"),
      shareButton("Vyzvat kámoše odkazem", url, `V Holubí poště mám ${plural(my.total, "bod", "body", "bodů")}. Dáš víc?`),
      button("Na úvod", () => { challenge = null; history.replaceState(null, "", location.pathname + location.search); home(); })),
    h("h2", {}, `Doručeno: ${race.log.length}`),
    race.log.length
      ? h("table", {}, race.log.map(d => h("tr", {}, h("td", {}, CITIES[d.i][0], h("small", {}, CITIES[d.i][1])), h("td", {}, d.km <= BULLSEYE ? "přesně" : `${fmt(d.km)} km vedle`), h("td", {}, `+${d.p}`))))
      : h("p", {}, "Tentokrát nic. Zkus shodit dopis blíž k cíli."));
}

/* ---------- ovládání ---------- */
const steer = { mouse: null, touch: null }, keys = new Set(), canvas = $("#globe");
addEventListener("pointermove", e => {
  if (e.pointerType === "mouse") steer.mouse = [e.clientX, e.clientY];
  else if (steer.touch?.id === e.pointerId) steer.touch.to = [e.clientX, e.clientY];
});
canvas.addEventListener("pointerdown", e => {
  if (phase !== "fly" && phase !== "count") return;
  if (e.pointerType === "mouse") { steer.mouse = [e.clientX, e.clientY]; if (e.button === 0) drop(); }
  else if (!steer.touch) steer.touch = { id: e.pointerId, from: [e.clientX, e.clientY], to: [e.clientX, e.clientY] };
});
for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, e => { if (steer.touch?.id === e.pointerId) steer.touch = null; });
$("#drop").addEventListener("pointerdown", e => { e.preventDefault(); drop(); });
$("#drop").addEventListener("click", e => { if (e.detail === 0) drop(); });
const MOVES = { ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
addEventListener("keydown", e => {
  if (phase !== "fly" && phase !== "count") return;
  if (e.code in MOVES || e.code === "ShiftLeft" || e.code === "ShiftRight") { keys.add(e.code); steer.mouse = null; if (e.code in MOVES) e.preventDefault(); }
  if (e.code === "Space") { e.preventDefault(); if (!e.repeat) drop(); }
  const n = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
  if (n && !e.repeat) hint(n[1] === "4" ? "ex" : n[1] - 1);
});
addEventListener("keyup", e => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
$("#mute").addEventListener("click", e => { muted = !muted; store.set("muted", muted ? "1" : "0"); muteLabel(); e.currentTarget.blur(); });
$("#quit").addEventListener("click", home);
function muteLabel() { $("#mute").textContent = muted ? "Zapnout zvuk" : "Ztlumit"; }
muteLabel();

function wanted() {
  let x = 0, y = 0, f = 0;
  for (const k of keys) if (MOVES[k]) { x += MOVES[k][0]; y += MOVES[k][1]; }
  if (x || y) f = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 0.3 : 1;
  else if (steer.touch) {
    x = steer.touch.to[0] - steer.touch.from[0]; y = steer.touch.from[1] - steer.touch.to[1];
    f = Math.min(1, Math.max(0, Math.hypot(x, y) - 6) / 64);
  } else if (steer.mouse) {
    const { cx, cy, w, h } = globe.view;
    x = steer.mouse[0] - cx; y = cy - steer.mouse[1];
    f = Math.min(1, Math.max(0, Math.hypot(x, y) - 14) / (Math.min(w, h) * 0.26));
  }
  const d = Math.hypot(x, y) || 1;
  return [x / d * f * SPEED, y / d * f * SPEED];
}

/* ---------- smyčka ---------- */
let last = performance.now(), idle = 15, lastSecond = null;
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (ms - last) / 1000), secs = ms / 1000;
  last = ms;
  if (phase !== "count" && phase !== "fly") {
    idle = wrap(idle + dt * 4);
    globe.draw({ center: [idle, 22], pins: phase === "results" ? race.pins : [], dt, now: secs });
    return;
  }
  tick(dt);
  if (phase !== "count" && phase !== "fly") return;
  const t = now();
  globe.draw({
    center: race.pos, dt, now: secs, pins: race.pins, others: race.others,
    me: { pos: race.pos, angle: race.angle, speed: Math.hypot(...race.v), color: COLORS[0], dizzy: t < race.dizzy },
    hints: [...race.hand.filter(c => c.hint && !(c.from > t)), ...(race.exHint && race.shownEx >= 0 ? [{ i: race.express[race.shownEx] }] : [])],
  });
}
function tick(dt) {
  const t = now();
  if (phase === "count") {
    const n = Math.ceil(-t);
    if (n !== race.count) { race.count = n; if (n > 0) { say(String(n), "count"); beep([[440, 0, 0.1]]); } }
    if (t < 0) return;
    setPhase("fly"); say("Leť!", "good"); beep([[880, 0, 0.3]]);
  }
  if (t >= RACE) return finish();
  const want = t < race.dizzy ? [0, 0] : wanted(), k = 1 - Math.exp(-dt * 7);
  race.v = race.v.map((v, i) => v + (want[i] - v) * k);
  if (Math.hypot(...race.v) > 25) race.angle = Math.atan2(race.v[1], race.v[0]);
  race.pos = move(race.pos, ...race.v, dt);
  while (race.trace.length <= t) race.trace.push([...race.pos]);

  for (const o of race.others) {
    if (o.ghost) {
      const p = traceAt(o.run.trace, t), q = traceAt(o.run.trace, t + 0.4);
      const dx = wrap(q[0] - p[0]) * Math.cos(p[1] / 57.3), dy = q[1] - p[1];
      if (Math.hypot(dx, dy) > 0.2) o.angle = Math.atan2(dy, dx);
      o.pos = p; o.score = totalAt(o.run.events, t);
    } else if (o.pos) {
      const f = 1 - Math.exp(-dt * 9);
      o.pos = [wrap(o.pos[0] + wrap(o.goal[0] - o.pos[0]) * f), o.pos[1] + (o.goal[1] - o.pos[1]) * f];
    }
  }
  if (race.live && room && t - race.sent > 0.12) {
    race.sent = t;
    room.pos({ lon: race.pos[0], lat: race.pos[1], a: race.angle, score: totalAt(race.events) });
  }
  if (activeExpress(t) !== race.shownEx) {
    const was = race.shownEx;
    cards();
    if (race.shownEx >= 0) { say(`Expres: ${CITIES[race.express[race.shownEx]][0]}`, "express"); beep([[784, 0, 0.1], [784, 0.15, 0.1], [1047, 0.3, 0.2]]); }
    else if (was >= 0 && !race.taken[was]) say("Expres propadl", "bad");
  }
  if (race.hand.some(c => c.from && c.from <= t)) { race.hand.forEach(c => { if (c.from <= t) delete c.from; }); cards(); }
  const left = Math.ceil(RACE - t);
  if (left !== lastSecond) {
    lastSecond = left;
    $("#clock").textContent = clock(left);
    $("#clock").classList.toggle("low", left <= 15);
    if (left <= 5) beep([[440, 0, 0.08]]);
    if (race.others.length) board();
  }
}
// Na skryté kartě se nekreslí, ale závod musí skončit včas i tam
setInterval(() => { if (document.hidden && (phase === "count" || phase === "fly")) tick(0); }, 500);

function fromLink() {
  const [key, value] = location.hash.slice(1).split("=");
  if (key === "vyzva") { challenge = unpackChallenge(value ?? ""); if (!challenge) note = "Odkaz s výzvou je poškozený. Popros kámoše, ať ho pošle znovu."; home(); }
  else if (key === "zavod" && parseCode(value ?? "")) { home(); $("#code").value = parseCode(value); if (!myName) { $("#name").focus(); } }
  else home();
}
addEventListener("hashchange", fromLink);
addEventListener("pagehide", () => room?.close());
addEventListener("pageshow", e => { if (e.persisted && room) handlers.error("Spojení se závodem se přerušilo."); });
fromLink();
requestAnimationFrame(frame);
