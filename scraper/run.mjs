// Haalt per winkel de aanbiedingen op en controleert of het resultaat bruikbaar is.
// Gebruik: node run.mjs [winkel,winkel]   → schrijft out/<winkel>.json en out/report.json
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import { STORES } from './stores.mjs';
import { isoDate } from './lib.mjs';

const only = process.argv[2] ? process.argv[2].split(',') : Object.keys(STORES);
const OUT = 'out';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Date();
const TODAY = isoDate(today);

// Minimale eisen voordat een winkel als "gelukt" telt
const MIN_OFFERS = { aldi: 60, lidl: 25, jumbo: 60, plus: 80, dirk: 60, dekamarkt: 50, poiesz: 60, hoogvliet: 60 };

const REJECT = /^(weigeren|alles weigeren|alle cookies weigeren|afwijzen|alleen (functionele|noodzakelijke)( cookies)?|niet akkoord|nee, bedankt)$/i;
async function rejectCookies(page) {
  for (let i = 0; i < 3; i++) {
    const clicked = await page.evaluate(src => {
      const re = new RegExp(src, 'i');
      const b = [...document.querySelectorAll('button,a,[role=button]')].find(e => re.test((e.innerText || '').trim()) && e.offsetParent !== null);
      if (b) { b.click(); return (b.innerText || '').trim(); }
      return null;
    }, REJECT.source);
    if (clicked) return clicked;
    await sleep(1000);
  }
  return null;
}
async function scrollAll(page) {
  let last = 0, same = 0;
  for (let i = 0; i < 150 && same < 4; i++) {
    const h = await page.evaluate(() => {
      window.scrollBy(0, 1200);
      const sc = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
      if (sc) sc.scrollTop += 1200;
      return document.body.innerText.length + (sc ? sc.scrollTop : 0) + window.scrollY;
    });
    same = h === last ? same + 1 : 0; last = h;
    await sleep(450);
  }
}

function check(key, offers) {
  const n = offers.length, pct = f => n ? Math.round(100 * offers.filter(f).length / n) : 0;
  const s = {
    aanbiedingen: n,
    metPrijs: pct(o => o.price != null || o.mech),
    metOudePrijs: pct(o => o.was != null),
    metFoto: pct(o => o.img),
    geldigVandaagOfLater: pct(o => o.to && o.to >= TODAY),
    week: [...new Set(offers.map(o => `${o.from}..${o.to}`))].slice(0, 4),
  };
  const problems = [];
  if (n < (MIN_OFFERS[key] || 30)) problems.push(`te weinig aanbiedingen (${n})`);
  if (s.metPrijs < 80) problems.push(`te weinig prijzen (${s.metPrijs}%)`);
  if (s.geldigVandaagOfLater < 80) problems.push(`veel verlopen of zonder datum (${s.geldigVandaagOfLater}% geldig)`);
  s.ok = problems.length === 0; s.problemen = problems;
  return s;
}

const browser = await chromium.launch();
await fs.mkdir(OUT, { recursive: true });
const report = { datum: TODAY, tijd: new Date().toISOString(), winkels: {} };
for (const key of only) {
  const st = STORES[key];
  const ctx = await browser.newContext({
    locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', viewport: { width: 1280, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  const page = await ctx.newPage();
  let offers = [], skipped = [], err = null, status = null, fallbackUsed = false;
  try {
    const resp = await page.goto(st.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    status = resp && resp.status();
    await sleep(4000);
    await rejectCookies(page);
    await sleep(1000);
    if (st.prepare) await st.prepare(page);
    await scrollAll(page);
    await sleep(1500);
    const raw = st.multi ? await st.multi(page, scrollAll) : await page.evaluate(`(${st.extract})(document)`);
    const all = st.normalize(raw, today);
    offers = all.filter(o => !o._skip); skipped = all.filter(o => o._skip).map(o => o._skip);
    if (st.fallback && !check(key, offers).ok) {
      console.log(key, 'eigen site onvoldoende (' + offers.length + '), terugval wordt gebruikt');
      const fb = await st.fallback(page, today);
      const fo = fb.filter(o => !o._skip);
      if (fo.length > offers.length) { offers = fo; skipped = fb.filter(o => o._skip).map(o => o._skip); fallbackUsed = true; }
    }
    if (!offers.length) await fs.writeFile(`${OUT}/${key}.debug.html`, await page.content());
  } catch (e) { err = String(e).slice(0, 400); }
  const s = check(key, offers); s.http = status; if (err) { s.ok = false; s.problemen.push('fout: ' + err); }
  s.overgeslagen = skipped.length; if (fallbackUsed) s.bron = 'terugval';
  report.winkels[key] = s;
  await fs.writeFile(`${OUT}/${key}.json`, JSON.stringify({ store: key, opgehaald: report.tijd, offers, overgeslagen: skipped }, null, 1));
  console.log(key, JSON.stringify(s));
  await ctx.close();
}
await browser.close();
await fs.writeFile(`${OUT}/report.json`, JSON.stringify(report, null, 1));

// Leesbaar overzicht voor GitHub
let md = `## Supermarktwijzer ophalen — ${TODAY}\n\n| Winkel | Status | Aanbiedingen | Prijs | Oude prijs | Foto | Geldig | Weken |\n|---|---|---|---|---|---|---|---|\n`;
for (const [k, s] of Object.entries(report.winkels))
  md += `| ${k} | ${s.ok ? '✅' : '❌ ' + s.problemen.join('; ')} | ${s.aanbiedingen} | ${s.metPrijs}% | ${s.metOudePrijs}% | ${s.metFoto}% | ${s.geldigVandaagOfLater}% | ${s.week.join(', ')} |\n`;
await fs.writeFile(`${OUT}/report.md`, md);
console.log(md);
