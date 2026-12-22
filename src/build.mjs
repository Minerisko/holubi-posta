import fs from "node:fs";
import { build } from "esbuild";
import { presimplify, simplify, quantile } from "topojson-simplify";
import { neighbors } from "topojson-client";

process.chdir(import.meta.dirname);

// Mapa: zjednodušené hranice a barva 0–3 tak, aby se sousedé pokud možno lišili
const world = JSON.parse(fs.readFileSync("node_modules/world-atlas/countries-50m.json", "utf8"));
const geoms = world.objects.countries.geometries;
const near = neighbors(geoms);
const tint = [], order = geoms.map((_, i) => i).sort((a, b) => near[b].length - near[a].length);
for (const i of order) {
  const used = near[i].map(j => tint[j]), prefer = [0, 1, 2, 3].map(k => (k + i) % 4);
  tint[i] = prefer.find(k => !used.includes(k)) ?? prefer[0];
}
geoms.forEach((g, i) => { g.properties = { c: tint[i] }; delete g.id; });
delete world.objects.land;
const pre = presimplify(world);
const small = simplify(pre, quantile(pre, 0.3));
small.arcs = small.arcs.map(a => a.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]));
delete small.bbox;
fs.writeFileSync("map.json", JSON.stringify(small));

const { outputFiles } = await build({ entryPoints: ["main.js"], bundle: true, minify: true, write: false, format: "iife", target: "es2022", loader: { ".json": "json" } });
const js = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const V = "node_modules/@fontsource-variable/", LATIN = "U+0000-00FF,U+0131,U+2000-206F,U+20AC,U+2122", EXT = "U+0100-02BA,U+1E00-1E9F";
const fonts = [
  ["Sofia Sans", V + "sofia-sans/files/sofia-sans-", "-wght-normal", "1 1000"],
  ["Sofia Sans Extra Condensed", V + "sofia-sans-extra-condensed/files/sofia-sans-extra-condensed-", "-wght-normal", "1 1000"],
  ["Patrick Hand", "node_modules/@fontsource/patrick-hand/files/patrick-hand-", "-400-normal", "400"],
].flatMap(([name, pre, post, weight]) => [["latin", LATIN], ["latin-ext", EXT]].map(([set, range]) =>
  `@font-face{font-family:"${name}";font-weight:${weight};font-display:swap;unicode-range:${range};src:url(data:font/woff2;base64,${fs.readFileSync(pre + set + post + ".woff2", "base64")}) format("woff2")}`)).join("\n");

const html = fs.readFileSync("template.html", "utf8").replace("/*FONTS*/", () => fonts).replace("/*APP*/", () => js);
fs.writeFileSync("../index.html", html);
console.log("index.html", Math.round(html.length / 1024), "kB");
