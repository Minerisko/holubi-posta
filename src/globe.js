import { geoOrthographic, geoPath, geoGraticule10, geoDistance } from "d3-geo";
import { feature, mesh } from "topojson-client";
import topo from "./map.json";
import { BULLSEYE, coords, bearing, SPEED, wind, wrap } from "./logic.js";
import { CITIES } from "./cities.js";

const LAND = ["#fff6dc", "#ffe7a8", "#ffd9c7", "#dff0cf"], SEA = "#2f7fc4", INK = "#14233f", RED = "#e0342b";
export const COLORS = ["#ffffff", "#ffc928", "#ff7a59", "#8ee0b0", "#d9a8ff", "#ff9fc6", "#7fe3f2", "#c9d36a"];

// Mapa se kreslí vlastní rychlou cestou: body jsou předem převedené na jednotkové vektory
const DEG = Math.PI / 180;
const vec = ([lon, lat]) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
function prepare(line, tint) {
  const pts = [];
  line.forEach((c, i) => {
    const b = vec(c);
    if (i) {
      const a = vec(line[i - 1]), n = Math.ceil(Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / (3 * DEG));
      for (let k = 1; k < n; k++) {
        const m = a.map((v, j) => v + (b[j] - v) * k / n), l = Math.hypot(...m) || 1;
        pts.push(...m.map(v => v / l));
      }
    }
    pts.push(...b);
  });
  const mid = [0, 0, 0];
  pts.forEach((v, i) => { mid[i % 3] += v; });
  const l = Math.hypot(...mid) || 1, center = mid.map(v => v / l);
  let min = 1;
  for (let i = 0; i < pts.length; i += 3) min = Math.min(min, pts[i] * center[0] + pts[i + 1] * center[1] + pts[i + 2] * center[2]);
  return { pts: new Float32Array(pts), center, r: Math.acos(Math.max(-1, min)), tint };
}
const rings = topo.objects.countries.geometries.flatMap(g => {
  const { geometry } = feature(topo, g);
  if (!geometry) return [];
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polys.flat().map(ring => prepare(ring, g.properties.c));
});
// Čáry bez umělých řezů podél 180. poledníku a u jižního pólu
const cut = c => Math.abs(c[0]) > 179.98 || c[1] < -89.9;
const lines = mesh(topo).coordinates.flatMap(line => {
  const parts = [[line[0]]];
  for (let i = 1; i < line.length; i++) {
    if (cut(line[i]) && cut(line[i - 1])) parts.push([line[i]]); else parts.at(-1).push(line[i]);
  }
  return parts.filter(p => p.length > 1).map(p => prepare(p));
});
const graticule = geoGraticule10();
const calm = matchMedia("(prefers-reduced-motion: reduce)");

export function createGlobe(canvas) {
  const ctx = canvas.getContext("2d");
  const proj = geoOrthographic().precision(0.6);
  const path = geoPath(proj, ctx);
  let w = 0, h = 0, cx = 0, cy = 0, R = 0;
  const streaks = Array.from({ length: 130 }, () => ({ lon: 0, lat: 0, life: 0 }));

  function resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    w = innerWidth; h = innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.sqrt(w * h) * 0.78;
    cx = w / 2; cy = h * 0.46;
    const corner = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    proj.scale(R).translate([cx, cy]).clipAngle(corner < R ? Math.min(90, Math.asin(corner / R) * 57.3 + 2) : 90);
  }
  addEventListener("resize", resize);
  resize();

  const facing = (p, center) => geoDistance(p, center) < Math.PI / 2 - 0.02;

  const basis = ([lon, lat]) => [
    [-Math.sin(lon * DEG), Math.cos(lon * DEG), 0],
    [-Math.sin(lat * DEG) * Math.cos(lon * DEG), -Math.sin(lat * DEG) * Math.sin(lon * DEG), Math.cos(lat * DEG)],
    vec([lon, lat]),
  ];
  // Plocha: body za obzorem se přitáhnou na okraj glóbu. Čára: za obzorem se přeruší.
  function trace(pts, e, n, c, closed) {
    let px = 1e9, py = 1e9, down = false;
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i], y = pts[i + 1], z = pts[i + 2];
      let u = x * e[0] + y * e[1], v = x * n[0] + y * n[1] + z * n[2];
      if (x * c[0] + y * c[1] + z * c[2] < 0) {
        if (!closed) { down = false; continue; }
        const l = Math.hypot(u, v) || 1; u /= l; v /= l;
      }
      const sx = cx + u * R, sy = cy - v * R;
      if (down && i < pts.length - 3 && Math.abs(sx - px) + Math.abs(sy - py) < 1.4) continue;
      if (down) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
      down = true; px = sx; py = sy;
    }
    if (closed) ctx.closePath();
  }

  function bird(x, y, angle, scale, color, flap, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + 9 * scale, y + 16 * scale); ctx.rotate(-angle); ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(20,35,63,.22)"; shape(flap); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y); ctx.rotate(-angle); ctx.scale(scale, scale);
    ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.strokeStyle = INK; ctx.fillStyle = color;
    shape(flap); ctx.fill(); ctx.stroke();
    // hlava, oko, zobák a dopis
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.rect(24, -6, 9, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(28.5, 0, 2, 0, 7); ctx.fill();
    ctx.fillStyle = "#ff9d2e"; ctx.beginPath(); ctx.moveTo(18, -3); ctx.lineTo(25, 0); ctx.lineTo(18, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(14, 0, 6.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(15.5, 3.4 * s, 1.4, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  function shape(flap) {
    const s = 0.55 + 0.45 * Math.cos(flap);
    ctx.beginPath();
    for (const m of [1, -1]) {
      ctx.moveTo(9, 3 * m);
      ctx.quadraticCurveTo(10, 20 * m * s, -4, 32 * m * s);
      ctx.quadraticCurveTo(-9, 26 * m * s, -8, 18 * m * s);
      ctx.quadraticCurveTo(-11, 12 * m * s, -7, 4 * m);
      ctx.closePath();
    }
    ctx.moveTo(-12, 0); ctx.lineTo(-26, -9); ctx.lineTo(-22, 0); ctx.lineTo(-26, 9); ctx.closePath();
    ctx.moveTo(16, 0); ctx.ellipse(0, 0, 16, 7.5, 0, 0, Math.PI * 2);
  }
  function label(text, x, y, color = INK, size = 15) {
    ctx.font = `700 ${size}px "Sofia Sans", sans-serif`; ctx.textAlign = "center"; ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255,255,255,.92)"; ctx.lineWidth = 4; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  function draw({ center, me, others = [], pins = [], hints = [], dt = 0, now = 0 }) {
    proj.rotate([-center[0], -center[1]]);
    ctx.fillStyle = "#bfe3f7"; ctx.fillRect(0, 0, w, h);
    if (R < Math.hypot(w, h) / 2 + 20) {
      ctx.fillStyle = "#e3f4fd"; ctx.beginPath(); ctx.arc(cx, cy, R + 12, 0, 7); ctx.fill();
    }
    ctx.fillStyle = SEA; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.16)"; ctx.lineWidth = 1; ctx.beginPath(); path(graticule); ctx.stroke();
    const [e, n, c] = basis(center), reach = proj.clipAngle() * DEG;
    const visible = it => Math.acos(Math.max(-1, Math.min(1, it.center[0] * c[0] + it.center[1] * c[1] + it.center[2] * c[2]))) < reach + it.r && it.r * R > 0.8;
    const seen = rings.filter(visible);
    LAND.forEach((color, k) => {
      ctx.beginPath();
      for (const it of seen) if (it.tint === k) trace(it.pts, e, n, c, true);
      ctx.fillStyle = color; ctx.fill("evenodd");
    });
    ctx.beginPath();
    for (const it of lines) if (visible(it)) trace(it.pts, e, n, c, false);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.lineJoin = "round"; ctx.stroke();

    // proužky větru
    ctx.lineCap = "round"; ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.beginPath();
    if (!calm.matches) for (const s of streaks) {
      s.life -= dt;
      if (s.life <= 0) {
        s.lon = wrap(center[0] + (Math.random() - 0.5) * 130); s.lat = Math.max(-62, Math.min(62, center[1] + (Math.random() - 0.5) * 90));
        s.life = 0.6 + Math.random() * 1.6;
      }
      const v = wind(s.lat);
      if (Math.abs(v) < 80) continue;
      s.lon = wrap(s.lon + v * 1.6 * dt / 111 / Math.cos(s.lat / 57.3));
      const a = [s.lon, s.lat], b = [wrap(s.lon - v / 180), s.lat];
      if (!facing(a, center)) continue;
      const p = proj(a), q = proj(b);
      if (p && q) { ctx.moveTo(...q); ctx.lineTo(...p); }
    }
    ctx.stroke();

    for (const pin of pins) {
      if (!facing(coords(pin.i), center)) continue;
      const [x, y] = proj(coords(pin.i));
      ctx.fillStyle = pin.missed ? "#fff" : RED; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.stroke();
      label(CITIES[pin.i][0], x, y - 11);
    }
    for (const o of others) {
      if (!o.pos || !facing(o.pos, center)) continue;
      const [x, y] = proj(o.pos);
      bird(x, y, o.angle, 0.8, o.color, now * 11 + x, o.ghost ? 0.7 : 1);
      label(o.name, x, y + 38, INK, 14);
    }
    if (me) {
      const [x, y] = proj(me.pos), ring = BULLSEYE / 6371 * R;
      ctx.strokeStyle = "rgba(224,52,43,.85)"; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(x, y, ring, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      for (const t of hints) {
        const a = -bearing(me.pos, coords(t.i)), r = 74;
        ctx.save(); ctx.translate(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.rotate(a);
        ctx.fillStyle = RED; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-8, -13); ctx.lineTo(-2, 0); ctx.lineTo(-8, 13); ctx.closePath(); ctx.stroke(); ctx.fill();
        ctx.restore();
      }
      bird(x, y, me.angle, 1.05, me.color, now * (6 + 9 * me.speed / SPEED), me.dizzy ? 0.55 : 1);
    }
  }
  return { draw, get view() { return { w, h, cx, cy, R }; } };
}
