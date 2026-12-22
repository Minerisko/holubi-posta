// Živý závod: prohlížeče se spojí přímo mezi sebou (WebRTC), hostitel je prostředník.
// Veřejný server PeerJS slouží jen k tomu, aby se podle kódu našly.
import { Peer } from "peerjs";
import { cleanName, cleanRun, EXPRESS_AT, newCode, parseCode } from "./logic.js";

const PREFIX = "holubi-posta-cz-";
export const MAX_PLAYERS = 8;
const options = () => globalThis.PEER_OPTIONS ?? {};
const finite = (v, lim) => Number.isFinite(v) && Math.abs(v) <= lim;

const cleanPos = m => (finite(m.lon, 181) && finite(m.lat, 91) && finite(m.a, 10) && finite(m.score, 1e5)
  ? { lon: m.lon, lat: m.lat, a: m.a, score: m.score } : null);

export const ERRORS = {
  "peer-unavailable": "Závod s tímhle kódem neexistuje. Zkontroluj kód u toho, kdo závod založil.",
  full: "Závod je plný, vejde se do něj " + MAX_PLAYERS + " holubů.",
  timeout: "Nepodařilo se spojit. Některé školní a firemní sítě přímé spojení blokují, zkuste výzvu odkazem.",
  left: "Hostitel závod opustil.",
  other: "Spojení se nepovedlo. Zkus to znovu, nebo pošli výzvu odkazem.",
};

export function hostRoom(name, on, tries = 3) {
  const room = newCode(), peer = new Peer(PREFIX + room, options());
  const guests = new Map(); // id -> {conn, name, run}
  let racing = null, closed = false;
  const me = { id: "host", name };
  const send = msg => { for (const g of guests.values()) if (g.conn.open) g.conn.send(msg); };
  const lobby = () => {
    const players = [me, ...[...guests].map(([id, g]) => ({ id, name: g.name }))];
    send({ t: "lobby", players }); on.lobby(players);
  };
  const express = (i, id) => {
    if (!racing || !(i in EXPRESS_AT) || racing.won[i]) return;
    racing.won[i] = id;
    send({ t: "express", i, id }); on.express(i, id);
  };
  const finish = (id, run) => {
    if (!racing || !run || !racing.ids.has(id)) return;
    racing.runs.set(id, run);
    results();
  };
  const results = () => {
    const runs = [...racing.runs].map(([id, r]) => ({ id, ...r }));
    const waiting = [...racing.ids].filter(id => !racing.runs.has(id)).length;
    send({ t: "results", runs, waiting }); on.results(runs, waiting);
    if (!waiting) { racing = null; lobby(); }
  };
  peer.on("open", () => { on.open(room); lobby(); });
  peer.on("disconnected", () => { if (!closed) peer.reconnect(); });
  peer.on("error", e => {
    if (e.type === "unavailable-id" && tries > 0) { closed = true; peer.destroy(); Object.assign(api, hostRoom(name, on, tries - 1)); }
    else if (!closed && !guests.size) on.error(ERRORS.other);
  });
  peer.on("connection", conn => {
    const id = conn.connectionId;
    const drop = () => {
      if (!guests.delete(id) || closed) return;
      send({ t: "gone", id }); on.gone(id);
      if (racing?.ids.delete(id)) results();
      lobby();
    };
    conn.on("data", m => {
      if (!m || typeof m !== "object") return;
      if (m.t === "hi" && !guests.has(id)) {
        if (guests.size + 1 >= MAX_PLAYERS) { conn.send({ t: "full" }); setTimeout(() => conn.close(), 500); return; }
        guests.set(id, { conn, name: cleanName(m.name) });
        conn.send({ t: "welcome", id });
        lobby();
      }
      if (!guests.has(id)) return;
      const pos = m.t === "pos" && cleanPos(m);
      if (pos) { on.pos(id, pos); for (const [gid, g] of guests) if (gid !== id && g.conn.open) g.conn.send({ t: "pos", id, ...pos }); }
      if (m.t === "express") express(m.i, id);
      if (m.t === "done") finish(id, cleanRun(m.run));
    });
    conn.on("close", drop);
    conn.on("error", drop);
  });
  const api = {
    host: true, id: "host",
    start(code) {
      racing = { ids: new Set(["host", ...guests.keys()]), runs: new Map(), won: {} };
      send({ t: "start", code }); on.start(code);
    },
    pos: p => send({ t: "pos", id: "host", ...p }),
    express: i => express(i, "host"),
    done: run => finish("host", run),
    close() { closed = true; peer.destroy(); },
  };
  return api;
}

export function joinRoom(room, name, on) {
  const peer = new Peer(options());
  let conn = null, closed = false, joined = false;
  const fail = text => { if (closed) return; closed = true; clearTimeout(timer); peer.destroy(); on.error(text); };
  const timer = setTimeout(() => fail(ERRORS.timeout), 15000);
  const api = {
    host: false, id: null,
    pos: p => conn?.open && conn.send({ t: "pos", ...p }),
    express: i => conn?.open && conn.send({ t: "express", i }),
    done: run => conn?.open && conn.send({ t: "done", run }),
    close() { closed = true; clearTimeout(timer); peer.destroy(); },
  };
  peer.on("open", () => {
    conn = peer.connect(PREFIX + room, { reliable: true });
    conn.on("open", () => conn.send({ t: "hi", name }));
    conn.on("close", () => fail(ERRORS.left));
    conn.on("data", m => {
      if (!m || typeof m !== "object") return;
      if (m.t === "welcome") { joined = true; clearTimeout(timer); api.id = m.id; on.open(room); }
      if (m.t === "full") fail(ERRORS.full);
      if (m.t === "lobby" && Array.isArray(m.players)) on.lobby(m.players.slice(0, MAX_PLAYERS).map(p => ({ id: String(p.id), name: cleanName(p.name) })));
      if (m.t === "start" && parseCode(m.code)) on.start(m.code);
      const pos = m.t === "pos" && cleanPos(m);
      if (pos) on.pos(m.id, pos);
      if (m.t === "express") on.express(m.i, m.id);
      if (m.t === "gone") on.gone(m.id);
      if (m.t === "results" && Array.isArray(m.runs)) {
        const runs = m.runs.slice(0, MAX_PLAYERS).map(r => { const c = cleanRun(r); return c && { id: String(r.id), ...c }; }).filter(Boolean);
        on.results(runs, m.waiting | 0);
      }
    });
  });
  peer.on("error", e => { if (!joined) fail(ERRORS[e.type] ?? ERRORS.other); });
  return api;
}
