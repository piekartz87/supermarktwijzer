// Haalbaarheidstest: open elke winkelpagina in een echte (headless) browser,
// laat alles laden en bewaar wat er binnenkomt. Nog geen parsing: dat gebeurt daarna.
import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const STORES = {
  ah:        { url: 'https://www.ah.nl/bonus' },
  plus:      { url: 'https://www.plus.nl/aanbiedingen' },
  lidl:      { url: 'https://www.lidl.nl/c/aanbiedingen/a10008785' },
  aldi:      { url: 'https://www.aldi.nl/aanbiedingen.html' },
  jumbo:     { url: 'https://www.jumbo.com/aanbiedingen/nu' },
  dirk:      { url: 'https://www.dirk.nl/aanbiedingen' },
  dekamarkt: { url: 'https://www.dekamarkt.nl/aanbiedingen' },
  poiesz:    { url: 'https://webwinkel.poiesz-supermarkten.nl/aanbiedingen' },
  hoogvliet: { url: 'https://hoogvliet.nl/aanbiedingen' },
};
const only = process.argv[2] ? process.argv[2].split(',') : Object.keys(STORES);
const OUT = 'out';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Cookiebanners: altijd de privacyvriendelijkste keuze
const REJECT = /^(weigeren|alles weigeren|alle cookies weigeren|afwijzen|alleen (functionele|noodzakelijke)( cookies)?|niet akkoord|nee, bedankt|ga verder zonder.*|zelf instellen)$/i;

async function rejectCookies(page) {
  for (let i = 0; i < 3; i++) {
    const clicked = await page.evaluate((src) => {
      const re = new RegExp(src, 'i');
      const els = [...document.querySelectorAll('button,a,[role=button]')];
      const b = els.find(e => re.test((e.innerText || '').trim()) && e.offsetParent !== null);
      if (b) { b.click(); return (b.innerText || '').trim(); }
      return null;
    }, REJECT.source);
    if (clicked) return clicked;
    await sleep(1000);
  }
  return null;
}

async function scrollAll(page) {
  // venster en het grootste scrollbare blok (bijv. PLUS) helemaal doorlopen
  let last = 0, same = 0;
  for (let i = 0; i < 120 && same < 4; i++) {
    const h = await page.evaluate(() => {
      window.scrollBy(0, 1200);
      const sc = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
      if (sc) sc.scrollTop += 1200;
      return document.body.innerText.length + (sc ? sc.scrollTop : 0) + window.scrollY;
    });
    same = h === last ? same + 1 : 0; last = h;
    await sleep(500);
  }
}

const browser = await chromium.launch();
const summary = {};
await fs.mkdir(OUT, { recursive: true });
for (const key of only) {
  const { url } = STORES[key];
  const ctx = await browser.newContext({
    locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', viewport: { width: 1280, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  const page = await ctx.newPage();
  const json = [];
  page.on('response', async res => {
    try {
      const ct = res.headers()['content-type'] || '';
      if (!/json/.test(ct) || json.length > 60) return;
      const body = await res.text();
      if (body.length < 300 || body.length > 3_000_000) return;
      json.push({ url: res.url(), status: res.status(), len: body.length, body });
    } catch {}
  });
  const s = { url };
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    s.status = resp && resp.status();
    await sleep(4000);
    s.cookie = await rejectCookies(page);
    await sleep(1500);
    await scrollAll(page);
    await sleep(2000);
    s.finalUrl = page.url();
    s.title = await page.title();
    const html = await page.content();
    s.htmlKB = Math.round(html.length / 1024);
    s.text = await page.evaluate(() => document.body.innerText.length);
    s.imgs = await page.evaluate(() => document.images.length);
    s.euroHits = await page.evaluate(() => (document.body.innerText.match(/\d+[.,]\d\d/g) || []).length);
    s.blocked = /access denied|captcha|are you a robot|ben je een robot|cloudflare|request blocked|forbidden/i.test(await page.evaluate(() => document.body.innerText.slice(0, 3000)));
    await fs.writeFile(`${OUT}/${key}.html`, html);
    await fs.writeFile(`${OUT}/${key}.txt`, await page.evaluate(() => document.body.innerText));
    await page.screenshot({ path: `${OUT}/${key}.png`, fullPage: false });
  } catch (e) {
    s.error = String(e).slice(0, 300);
  }
  s.jsonResponses = json.length;
  await fs.writeFile(`${OUT}/${key}.json-responses.json`, JSON.stringify(json));
  summary[key] = s;
  console.log(key, JSON.stringify(s));
  await ctx.close();
}
await browser.close();
await fs.writeFile(`${OUT}/summary.json`, JSON.stringify(summary, null, 1));
