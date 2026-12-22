# Holubí pošta

Zeměpisný závod v prohlížeči. Jsi poštovní holub, letíš nad glóbem beze jmen a za dvě a půl minuty máš doručit co nejvíc dopisů do správných měst.

## Pravidla

- V zobáku máš vždy tři dopisy. Ty do těžších měst mají vyšší cenu (100, 200 nebo 300 bodů).
- Dopis shodíš kliknutím, mezerníkem nebo tlačítkem. Do 150 km od města jsou plné body, do 500 km část.
- Za každé další doručení bez chyby rostou body o 10 %, nejvýš o 50 %.
- Klepnutí na obálku ukáže směr, dopis pak má poloviční cenu.
- Třikrát za let přijde expres za 500 bodů. V živém závodě ho získá jen ten, kdo ho doručí první.

## Jak závodit s kámoši

- **Živě:** jeden hráč založí závod a pošle čtyřpísmenný kód nebo odkaz. Vejde se až 8 hráčů a všichni se vidí na mapě.
- **Odkazem:** po letu pošli výzvu. Kámoš dostane stejné dopisy a tvůj let uvidí vedle sebe.

Živý závod spojuje prohlížeče přímo mezi sebou (WebRTC). Hráči se najdou přes veřejný server [PeerJS](https://peerjs.com). Některé školní a firemní sítě přímé spojení blokují, výzva odkazem funguje i tam.

## Spuštění

Celá hra je v jediném souboru `index.html`, stačí ho otevřít. Aby fungovaly odkazy pro kámoše, zapni GitHub Pages: Settings → Pages → Deploy from a branch → `main`, složka `/ (root)`. U bezplatného účtu musí být repozitář veřejný.

## Úpravy

```
cd src
npm ci
npm test
npm run build
```

Města a adresáti jsou v `src/cities.js`, body a délka letu na začátku `src/logic.js`. Soubor `index.html` vzniká příkazem `npm run build`, needituj ho ručně.

## Použité zdroje

Mapa a souřadnice: Natural Earth (world-atlas). Knihovny: d3-geo, topojson (ISC), PeerJS (MIT). Písma: Sofia Sans, Sofia Sans Extra Condensed a Patrick Hand (SIL OFL 1.1).
