// Voegt de opgehaalde winkels samen met data/aanbiedingen.json.
// - Winkel geslaagd (report ok): de aanbiedingen van die winkel worden vervangen.
// - Winkel mislukt of niet opgehaald (bijv. AH): de bestaande aanbiedingen blijven staan.
// - Verlopen aanbiedingen gaan er altijd uit.
// - Velden die eerder handmatig zijn aangevuld (img, nut, ns, alc, url, match) gaan mee als de naam gelijk blijft.
import fs from 'node:fs/promises';
import { isoDate } from './lib.mjs';

const DATA = process.argv[2] || '../data/aanbiedingen.json';
const OUT = 'out';
const TODAY = isoDate(new Date());

const NAME = { aldi: 'Aldi', lidl: 'Lidl', jumbo: 'Jumbo', plus: 'Plus', dirk: 'Dirk', dekamarkt: 'DekaMarkt', poiesz: 'Poiesz', hoogvliet: 'Hoogvliet' };
const PREFIX = { Aldi: 'a', Lidl: 'l', Jumbo: 'j', AH: 'h', Plus: 'p', Dirk: 'd', DekaMarkt: 'k', Poiesz: 'z', Hoogvliet: 'v' };
const BRON = { aldi: 'aldi.nl', lidl: 'lidl.nl', jumbo: 'jumbo.com', plus: 'plus.nl', dirk: 'dirk.nl', dekamarkt: 'dekamarkt.nl', poiesz: 'poiesz-supermarkten.nl', hoogvliet: 'hoogvliet.nl' };
const KEEP = ['img', 'nut', 'ns', 'alc', 'match'];
const norm = s => String(s || '').toLowerCase().replace(/&/g, 'en').replace(/[^a-z0-9]+/g, '');
const dfmt = d => { const x = new Date(d + 'T12:00:00Z'); return `${['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'][x.getUTCDay()]} ${x.getUTCDate()} ${['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'][x.getUTCMonth()]}`; };

const data = JSON.parse(await fs.readFile(DATA, 'utf8'));
const report = JSON.parse(await fs.readFile(`${OUT}/report.json`, 'utf8'));
data.meta = data.meta || {}; data.meta.bronnen = data.meta.bronnen || {};

const changes = [];
let offers = data.offers || [];
for (const [key, s] of Object.entries(report.winkels)) {
  const store = NAME[key];
  if (!s.ok) { changes.push(`${store}: niet vervangen (${s.problemen.join('; ')}) — vorige gegevens blijven staan`); continue; }
  const fresh = JSON.parse(await fs.readFile(`${OUT}/${key}.json`, 'utf8')).offers;
  const old = offers.filter(o => o.store === store);
  const byName = new Map(old.map(o => [norm(o.name), o]));
  for (const o of fresh) {
    const prev = byName.get(norm(o.name));
    if (prev) for (const f of KEEP) if (o[f] == null && prev[f] != null) o[f] = prev[f];
  }
  offers = offers.filter(o => o.store !== store).concat(fresh);
  const froms = fresh.map(o => o.from).filter(Boolean).sort(), tos = fresh.map(o => o.to).filter(Boolean).sort();
  data.meta.bronnen[store] = {
    geldig: froms.length ? `${dfmt(froms[Math.floor(froms.length / 2)])} t/m ${dfmt(tos[Math.floor(tos.length / 2)])}` : '',
    status: `automatisch opgehaald: ${fresh.length} acties, ${s.metFoto}% met foto, ${s.metOudePrijs}% met oude prijs`,
    bron: s.bron === 'terugval' && key === 'lidl' ? 'Lidl-folder via folderz.nl (terugval: lidl.nl toonde geen productlijst)' : BRON[key], bijgewerkt: TODAY,
  };
  changes.push(`${store}: ${old.length} → ${fresh.length}`);
}

// dubbele (zelfde winkel, naam, prijs, actie) eruit
const dup = new Set();
offers = offers.filter(o => { const k = [o.store, norm(o.name), o.price, o.mech, o.from].join('|'); if (dup.has(k)) return false; dup.add(k); return true; });
// verlopen eruit, opruimen en nieuwe id's per winkel
const before = offers.length;
offers = offers.filter(o => !o.to || o.to >= TODAY);
const counters = {};
offers.sort((a, b) => (a.store > b.store ? 1 : a.store < b.store ? -1 : 0));
for (const o of offers) {
  const p = PREFIX[o.store] || 'x'; counters[p] = (counters[p] || 0) + 1; o.id = p + counters[p];
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null && !['price', 'was', 'brand', 'bt', 'unit'].includes(k)) delete o[k];
}
data.offers = offers;
data.meta.bijgewerkt = TODAY;
await fs.writeFile(DATA, JSON.stringify(data, null, 0).replace(/\},\{/g, '},\n{'));
console.log(`Verlopen verwijderd: ${before - offers.length}. Totaal nu: ${offers.length}.`);
console.log(changes.join('\n'));
await fs.writeFile(`${OUT}/merge.txt`, changes.join('\n') + `\nTotaal: ${offers.length}`);
