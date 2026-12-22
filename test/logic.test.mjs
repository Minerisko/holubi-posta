import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/logic.js";
import { CITIES } from "../src/cities.js";

const PRAHA = [14.42, 50.08];

test("stejný kód dá stejné dopisy a žádné město se neopakuje", () => {
  const a = L.deckFor("ABCD"), all = [...a.deck, ...a.express];
  assert.deepEqual(a, L.deckFor("ABCD"));
  assert.notDeepEqual(a.deck, L.deckFor("ABCE").deck);
  assert.equal(new Set(all).size, CITIES.length);
});
test("vzdálenost, směr a přesnost", () => {
  const paris = [2.35, 48.86];
  assert.ok(Math.abs(L.distance(PRAHA, paris) - 883) < 10);
  assert.ok(Math.abs(L.bearing([0, 0], [0, 10]) - Math.PI / 2) < 1e-9);
  assert.equal(L.accuracy(150), 1);
  assert.equal(L.accuracy(500), 0.5);
  assert.equal(L.accuracy(501), 0);
  assert.equal(L.points(200, 10, 0, false), 200);
  assert.equal(L.points(300, 10, 9, true), 225);
});
test("let přes datovou hranici a k pólu", () => {
  const [lon] = L.move([179.9, 0], L.SPEED, 0, 1);
  assert.ok(lon < -160);
  assert.equal(L.move([0, 77], 0, L.SPEED, 1)[1], L.MAX_LAT);
  assert.ok(L.wind(48) > 0 && L.wind(-48) > 0 && L.wind(14) < 0 && L.wind(75) === 0);
  assert.deepEqual(L.move([10, 48], 0, 0, 1), [10, 48]);
});
test("výzva přežije zabalení do odkazu", () => {
  const trace = Array.from({ length: L.RACE + 1 }, (_, i) => [L.wrap(170 + i), i / 3 - 20]);
  const runs = ["Žofka", "<b>x</b>"].map((name, k) => ({ name, events: [[3.2, 100 + k], [80, 450]], trace }));
  const text = L.packChallenge("ABCD", runs), out = L.unpackChallenge(text);
  assert.match(text, /^[\w.~-]+$/);
  assert.equal(out.code, "ABCD");
  assert.deepEqual(out.runs.map(r => L.totalAt(r.events)), [551, 550]);
  assert.ok(out.runs[0].trace.every((p, i) => L.distance(p, trace[i]) < 12));
  const five = L.packChallenge("ABCD", Array(9).fill(runs[0]));
  assert.equal(L.unpackChallenge(five).runs.length, L.MAX_RUNS);
  assert.ok(five.length < 5000, `odkaz má ${five.length} znaků`);
});
test("poškozený odkaz vrátí null", () => {
  for (const s of ["", "ABCD", "ABCD.x", "ABCD.W10~", "ABCD.%%%~AAAA", "AB1D.x~y"]) assert.equal(L.unpackChallenge(s), null, s);
  assert.equal(L.cleanRun({ name: "a", events: [[1, 99999]], trace: [] }), null);
});
test("stopa se mezi sekundami dopočítá i přes datovou hranici", () => {
  const p = L.traceAt([[179, 0], [-179, 10]], 0.5);
  assert.ok(Math.abs(Math.abs(p[0]) - 180) < 1e-9 && p[1] === 5);
});
