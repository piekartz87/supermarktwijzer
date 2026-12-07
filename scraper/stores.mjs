// Per winkel: waar de aanbiedingen staan, hoe we ze uit de pagina halen (extract, draait in de browser)
// en hoe we ze omzetten naar het formaat van de app (normalize, draait in Node).
import { num, eur, parseMech, parseRange, classify, brandType } from './lib.mjs';

// ---- hulpjes die IN de pagina draaien (moeten zelfstandig zijn) ----
const LEAVES = `const leaves=el=>{const o=[];const w=el.ownerDocument.createTreeWalker(el,4);let n;while(n=w.nextNode()){const p=n.parentElement;if(!p||/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName))continue;const t=n.textContent.replace(/\\s+/g,' ').trim();if(t)o.push(t)}return o};`;

const addDays = (iso, d) => { const x = new Date(iso + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const priceFromMech = (pm, price, was) => {
  // Zet prijs/oude prijs volgens de app-regels: price = totaal voor de hele actie.
  if (pm.total != null) return { price: pm.total, was: was != null ? Math.round(was * pm.n * 100) / 100 : null };
  return { price, was };
};

export const STORES = {
  // ------------------------------------------------------------------ ALDI
  aldi: {
    url: 'https://www.aldi.nl/aanbiedingen.html',
    extract: `(doc)=>{const s=doc.getElementById('__NEXT_DATA__');if(!s)return null;const d=JSON.parse(s.textContent);const a=JSON.parse(d.props.pageProps.apiData);const r=a.find(x=>x[0]==='OFFER_GET');return r?r[1].res:null}`,
    normalize(res, today) {
      if (!res) return [];
      const out = [], seen = new Set();
      for (const cat of res.categories || []) {
        for (const block of cat.content || []) {
          for (const id of block.productIds || []) {
            const p = res.algoliaDataMap[id]; if (!p || seen.has(id)) continue; seen.add(id);
            const pp = (p.promotionPrices || [])[0] || {}; const cp = p.currentPrice || {};
            if (/bloemen|planten|speelgoed|loungewear|keuken|winter|wonen|mode|klussen|tuin/i.test(block.title)) continue;
            const lvl = (p.hierarchicalCategories?.lvl0 || []).find(x => !/ALDI merken|Speciaal|Winnaars|Sint|Feest|Paas/i.test(x));
            const generic = /weekacties|a-merken|cucina|weekend|sla nog snel/i.test(block.title);
            const dept = lvl || (p.mainCategoryID || '').replace(/-/g, ' ') || (generic ? '' : block.title);
            let g = classify(dept, p.name);
            if (!g && /sinterklaas|kerst|pakjesavond/i.test(block.title)) g = classify(block.title, p.name);
            if (!g) { out.push({ _skip: p.name }); continue; }
            const img = (p.assets || []).find(a => a.type === 'primary')?.url;
            const from = pp.validFromLocalDate || cat.startDate, to = pp.validUntilLocalDate || cat.endDate;
            const pm = parseMech(cp.priceTagLabels?.promoText1);
            const dow = new Date(from + 'T12:00:00Z').getUTCDay();
            out.push({
              store: 'Aldi', name: p.name, brand: p.brandName || null, bt: p.brandName ? 'huismerk' : null, group: g,
              price: pp.priceValue ?? cp.priceValue ?? null, was: pp.strikePrice?.strikePriceValue ?? cp.strikePrice?.strikePriceValue ?? null,
              mech: /voor|gratis|halve/.test(pm.mech || '') ? pm.mech : undefined, unit: p.salesUnit || null,
              img: img ? img + '?bfc=on&wid=200&fmt=webp-alpha' : undefined,
              url: p.productSlug ? `https://www.aldi.nl/product/${p.productSlug}.html` : undefined,
              from, to, weekend: dow >= 5 || dow === 0 ? true : undefined,
            });
          }
        }
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ LIDL
  lidl: {
    url: 'https://www.lidl.nl/c/aanbiedingen/a10008785',
    async prepare(page) { // "Toon meer" net zo lang tot alles er staat
      let last = -1;
      for (let i = 0; i < 25; i++) {
        const n = await page.evaluate(() => document.querySelectorAll('.product-grid-box').length);
        if (n === last && i > 2) break; last = n;
        await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /toon meer|meer laden|bekijk meer/i.test(x.innerText)); if (b) { b.scrollIntoView(); b.click(); } window.scrollBy(0, 2000); });
        await page.waitForTimeout(1800);
      }
    },
    extract: `(doc)=>{${LEAVES}return [...doc.querySelectorAll('.product-grid-box')].map(t=>{let imp={};try{imp=JSON.parse(decodeURIComponent(t.getAttribute('data-gridbox-impression')||'{}'))}catch(e){}const a=t.querySelector('a[href*="/p/"]');const im=[...t.querySelectorAll('img')].map(i=>i.getAttribute('src')||'').find(s=>/lidl\\.nl\\/assets\\//.test(s));return {imp,leaves:leaves(t),href:a&&a.getAttribute('href'),img:im}})}`,
    normalize(rows, today) {
      const out = [];
      for (const r of rows || []) {
        const i = r.imp || {}; if (!/^(Food|F\+V)$/.test(i.category || i.categoryPrimary || '')) continue;
        const L = r.leaves.filter(t => !/^Rendered:/.test(t));
        const prices = L.filter(t => /^\d+\.\d\d$/.test(t)).map(Number);
        const lp = L.includes('met Lidl Plus');
        const unit = L.find(t => /^(per\s|\d[\d.,\s-]*\s*(g|gr|gram|kg|kilo|stuks?|ml|l|liter|cl|x)\b)/i.test(t) && !/=/.test(t)) || null;
        const dt = L.find(t => /\d{1,2}\/\d{1,2}\s*-\s*\d{1,2}\/\d{1,2}/.test(t));
        const { from, to } = parseRange(dt, today);
        const dept = (i.wonCategoryPrimary || '').split('/').slice(2).join(' ');
        const g = classify(dept, i.name); if (!g) { out.push({ _skip: i.name }); continue; }
        let price = prices.length ? prices[prices.length - 1] : i.price ?? null, was = null;
        if (prices.length >= 2) { was = prices[0]; price = prices[1]; }
        out.push({
          store: 'Lidl', name: i.name, brand: i.brand || null, bt: i.brand ? 'huismerk' : null, group: g, price, was, unit,
          lp: lp || undefined, img: r.img || undefined, url: r.href ? 'https://www.lidl.nl' + r.href : undefined, from, to,
        });
      }
      return out;
    },
    // Terugval als lidl.nl geen productlijst toont: de Lidl-folder via Folderz (foto's zijn uitsneden uit de folder).
    async fallback(page, today) {
      await page.goto('https://www.folderz.nl/winkels/lidl/aanbiedingen', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(2000);
      const rows = await page.evaluate(async () => {
        const out = [], seen = new Set();
        for (let p = 1; p <= 45; p++) {
          let h; try { h = await fetch('/winkels/lidl/aanbiedingen?sort=promo_popular_views_weekly_alpha&page=' + p).then(r => r.text()); } catch (e) { break; }
          const d = new DOMParser().parseFromString(h, 'text/html');
          const cards = [...d.querySelectorAll('a.js-offer-link-item')]; if (!cards.length) break;
          for (const c of cards) {
            const href = c.getAttribute('href'); if (seen.has(href)) continue; seen.add(href);
            const L = []; const w = d.createTreeWalker(c, 4); let n; while ((n = w.nextNode())) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) L.push(t); }
            const img = [...c.querySelectorAll('img')].map(i => i.getAttribute('data-src') || i.getAttribute('src') || '').find(s => /\/uploads\/offers\//.test(s));
            out.push({ href, L, img });
          }
        }
        return out;
      });
      const NF = /silvercrest|parkside|livarno|esmara|crivit|lupilu|pepperts|ernesto|tronic|ultimate speed|auriol|melinera|florabest|powerfix|playtive|meradiso|miomare|crelando|dobar|bebeconfort|babygo|rösle|rosle|leifheit|vileda|habau|rapid|grillmeister|home deluxe|carrera|vtech|graco|osann|roba\b|bayer design|capi europe|güde|gude|philips|braun|russell hobbs|bialetti|mexx|trust|w5 droogmolen|stoffer|fireworks|vuurwerk|nitro|torch|rattle|volcano|orcs|aansteeklont|kerststuk|kerstster|nordmann|theelicht|boeken|spel\b|speel|twister|kinetic|lego|puzzel|pyjama|hoodie|slippers|autostoel|kinderwagen/i;
      const add = (iso, n) => { const x = new Date(iso + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
      const t0 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(today);
      const dow = new Date(t0 + 'T12:00:00Z').getUTCDay(); const sunday = add(t0, (7 - dow) % 7);
      const out = [], seenN = new Set();
      for (const r of rows) {
        const days = r.L.find(t => /dag|vandaag|morgen/i.test(t)) || '';
        let m, from, to;
        if ((m = days.match(/^Over (\d+) dag/i))) { from = add(t0, +m[1]); if (from > sunday) continue; to = sunday; }
        else if ((m = days.match(/^(\d+) dag/i))) { if (+m[1] > 6) continue; from = t0; to = add(t0, +m[1]); }
        else if (/vandaag/i.test(days)) { from = t0; to = t0; } else continue;
        const name = r.L.find(t => !/^0$|^-\d+%$|dag|^€|vandaag|morgen/i.test(t)) || '';
        if (!name || NF.test(name)) continue;
        const k = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
        if (seenN.has(k)) { const ex = out.find(o => !o._skip && o.name.toLowerCase().replace(/[^a-z0-9]+/g, '') === k); if (ex && from < ex.from) ex.from = from; continue; }
        const g = classify('', name) || (/max & mila|kattenbrok|hondenbrok|pat[eé]/i.test(name) ? 'huishouden' : null);
        if (!g) { out.push({ _skip: name }); continue; }
        seenN.add(k);
        const ps = r.L.filter(t => /^€/.test(t)).map(t => num(t.replace(/\./g, '').replace(',', '.')));
        let price = ps.length ? ps[ps.length - 1] : null, was = ps.length > 1 ? ps[0] : null, mech;
        const pct = r.L.find(t => /^-\d+%$/.test(t));
        if (was && price && pct && Math.abs(was * (1 - parseInt(pct.slice(1)) / 100) - price) > 0.06) { mech = `${pct.slice(1)} korting`; price = null; was = null; }
        out.push({ store: 'Lidl', name, brand: null, bt: null, group: g, price, was, mech, unit: null, img: r.img || undefined,
          url: 'https://www.folderz.nl' + r.href, from, to });
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ JUMBO
  jumbo: {
    url: 'https://www.jumbo.com/aanbiedingen/nu',
    extract: `(doc)=>{const s=doc.getElementById('__NUXT_DATA__');if(!s)return null;const A=JSON.parse(s.textContent);const memo=new Map();const R=i=>{if(typeof i!=='number')return i;if(memo.has(i))return memo.get(i);const v=A[i];let o;if(Array.isArray(v)){if(typeof v[0]==='string'&&/^(Reactive|ShallowReactive|Ref|ShallowRef|EmptyRef|EmptyShallowRef|Set|Map|Date|BigInt|NuxtError)$/.test(v[0])){o=R(v[1]);}else{o=[];memo.set(i,o);for(const x of v)o.push(R(x));return o}}else if(v&&typeof v==='object'){o={};memo.set(i,o);for(const k in v)o[k]=R(v[k]);return o}else o=v;memo.set(i,o);return o};const out=[];A.forEach((v,i)=>{if(v&&typeof v==='object'&&!Array.isArray(v)&&'tags' in v&&'start' in v&&'title' in v&&'url' in v){try{out.push(R(i))}catch(e){}}});const grp=[];A.forEach((v,i)=>{if(v&&typeof v==='object'&&!Array.isArray(v)&&'promotions' in v&&'title' in v){try{const g=R(i);grp.push({title:g.title,ids:(g.promotions||[]).map(p=>p&&p.id)})}catch(e){}}});return {promos:out,groups:grp}}`,
    normalize(res, today) {
      if (!res) return [];
      const deptOf = {};
      for (const g of res.groups || []) { if (/nu in de aanbieding|per gangpad|overig/i.test(g.title)) continue; for (const id of g.ids || []) if (id && !deptOf[id]) deptOf[id] = g.title; }
      const out = [], seen = new Set();
      for (const p of res.promos || []) {
        if (!p || seen.has(p.id) || p.hidden) continue; seen.add(p.id);
        const tags = (p.tags || []).map(t => (t && (t.text || t)) || '').filter(x => typeof x === 'string');
        const tagText = tags.join(' ');
        const g = classify(deptOf[p.id] || p.group?.title || '', p.title); if (!g) { out.push({ _skip: p.title }); continue; }
        const pm = parseMech(tagText);
        let price = null; const m = tagText.match(/^\s*voor\s*(\d+[.,]\d\d)/i); if (m) price = num(m[1]);
        if (pm.total != null) price = pm.total;
        const d = s => { if (!s) return undefined; const x = typeof s === 'string' ? s : s.iso || s.date; const v = x ? String(x).slice(0, 10) : undefined; return v && v >= '2000' ? v : undefined; };
        const img = typeof p.image === 'string' ? p.image : p.image?.url || p.image?.src;
        out.push({
          store: 'Jumbo', name: p.title, brand: null, bt: null, group: g, price, was: null,
          mech: pm.mech, unit: p.subtitle && !/t\/m/.test(p.subtitle) ? p.subtitle.replace(/<br\s*\/?>/gi, ' · ').replace(/<[^>]+>/g, '').trim() : null,
          img: img || undefined, url: p.url ? new URL(p.url, 'https://www.jumbo.com').href : undefined,
          from: d(p.start), to: d(p.end),
        });
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ PLUS
  plus: {
    url: 'https://www.plus.nl/aanbiedingen',
    // Op ma/di staat de nieuwe week achter het tabblad "Vanaf woensdag": we halen beide.
    async multi(page, scrollAll) {
      const shots = [await page.evaluate(`(${this.extract})(document)`)];
      const has = await page.evaluate(() => !![...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Vanaf woensdag'));
      if (has) {
        await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Vanaf woensdag').click());
        await page.waitForTimeout(3500);
        let best = null;
        for (let i = 0; i < 160; i++) {
          const done = await page.evaluate(() => { const sc = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0]; const before = sc ? sc.scrollTop : window.scrollY; if (sc) sc.scrollTop += 500; window.scrollBy(0, 500); return (sc ? sc.scrollTop : window.scrollY) === before; });
          await page.waitForTimeout(350);
          if (i % 10 === 9 || done) { const s2 = await page.evaluate(`(${this.extract})(document)`); if (!best || s2.cards.length > best.cards.length) best = s2; }
          if (done && i > 20) break;
        }
        if (best) shots.push(best);
      }
      return shots;
    },
    extract: `(doc)=>{${LEAVES}const body=leaves(doc.body).join('\\n');const per=(body.match(/(Maandag|Dinsdag|Woensdag|Donderdag|Vrijdag|Zaterdag|Zondag) \\d+ \\w+ t\\/m \\w+ \\d+ \\w+/)||[])[0]||'';const cards=[];const seen=new Set();let dept='';for(const h of doc.querySelectorAll('h2,h3')){const t=h.textContent.trim();let c=h,ok=false;for(let i=0;i<10&&c.parentElement;i++){c=c.parentElement;if(c.querySelectorAll('h3').length>1)break;if(c.querySelector('img[data-image]')&&leaves(c).some(x=>/^\\d+\\.$/.test(x))){ok=true;break}}if(!ok){dept=t;cards.push({hdr:t});continue}if(seen.has(c))continue;seen.add(c);const im=c.querySelector('img[data-image]');cards.push({name:t,dept,leaves:leaves(c),img:im&&im.getAttribute('src')})}return {per,cards}}`,
    normalize(shots, today) {
      const out = [];
      for (const s of shots || []) {
        if (!s) continue;
        const pr = parseRange(s.per.toLowerCase().replace(/(\d+) (\w{3})\w* t\/m/, '$1 $2 t/m'), today);
        const CATS = /^(Aardappelen, groente, fruit|Verse maaltijden.*|Vlees, kip|Vis|Vleesvervangers.*|Kaas|Vleeswaren.*|Zuivel.*|Brood.*|Broodbeleg.*|Frisdrank.*|Koffie, thee|Bier|Wijn.*|Pasta.*|Sauzen.*|Koek.*|Borrel.*|Diepvries|Gezondheid|Drogisterij|Huishouden|Bloemen.*|Koken.*|Huisdier|Baby.*|Gratis bezorging)$/;
        let real = ''; const seenN = new Set();
        for (const c of s.cards) {
          if (c.hdr) { if (CATS.test(c.hdr)) real = c.hdr; continue; }
          c.dept = real;
          if (seenN.has(c.name)) continue; seenN.add(c.name);
          const L = c.leaves; const i = L.indexOf(c.name);
          const mechT = L.slice(0, Math.max(i, 0)).join(' ');
          const after = L.slice(i + 1);
          const ex = after.find(t => /^Bijv\./.test(t));
          const unit = (after.find(t => /^Per /.test(t)) || '').replace(/^Per /, '') || null;
          const tm = after.find(t => /^t\/m /.test(t));
          const k = after.findIndex(t => /^\d+\.$/.test(t));
          const price = k >= 0 ? num(after[k] + after[k + 1]) : null;
          const wasT = k >= 0 ? after.slice(k + 2).find(t => /^\d+\.\d\d/.test(t)) : null;
          const was = wasT ? num(wasT.split('-')[0]) : null;
          const pm = parseMech(mechT);
          if (/gratis bezorging/i.test(c.dept) || (price == null && !pm.mech)) continue;
          const g = classify(c.dept, c.name); if (!g) { out.push({ _skip: c.name }); continue; }
          const to = tm ? parseRange(tm, today).to : pr.to;
          out.push({
            store: 'Plus', name: c.name + (ex ? ` (${ex.replace(/^Bijv\.\s*/, 'bijv. ').replace(/ van [\d.]+ voor [\d.]+\.?$/, '')})` : ''),
            brand: /PLUS/.test(c.name) ? 'PLUS' : null, bt: /PLUS/.test(c.name) ? 'huismerk' : null, group: g,
            price, was, mech: pm.mech, unit, img: c.img ? c.img.replace(/^\/\//, 'https://').replace(/\?.*$/, '?w=200&h=200&fit=pad&fm=webp&q=80') : undefined,
            url: 'https://www.plus.nl/aanbiedingen', from: pr.from, to: to || pr.to,
          });
        }
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ DIRK
  dirk: {
    url: 'https://www.dirk.nl/aanbiedingen',
    extract: `(doc)=>{${LEAVES}const top=leaves(doc.body).slice(0,60).join(' ');return {top,cards:[...doc.querySelectorAll('article[data-product-id]')].map(a=>{const q=s=>{const e=a.querySelector(s);return e?e.textContent.replace(/\\s+/g,' ').trim():''};const pl=a.querySelector('.price-large'),ps=a.querySelector('.price-small');const im=a.querySelector('img.main-image');const ln=a.querySelector('a[href]');const nut=[...a.querySelectorAll('img.nutri')].map(i=>i.alt).join(' ');return {id:a.getAttribute('data-product-id'),title:q('.title'),sub:q('.subtitle'),label:q('.description'),reg:q('.regular-price'),big:pl?pl.textContent.trim():'',euros:pl?/hasEuros/.test(pl.className):false,small:ps?ps.textContent.trim():'',img:im&&im.getAttribute('src'),href:ln&&ln.getAttribute('href'),dept:(a.closest('section')&&a.closest('section').querySelector('h2')||{}).textContent||'',nut}})}}`,
    normalize(res, today) {
      if (!res) return [];
      const to = parseRange(res.top.toLowerCase().replace(/tot en met\s*\w*\s*(\d+)\s*(\w{3})\w*/, 't/m $1 $2'), today).to;
      const from = to ? addDays(to, -6) : undefined;
      const out = [], seen = new Set();
      for (const c of res.cards) {
        if (seen.has(c.id)) continue; seen.add(c.id);
        const price = c.euros ? num(`${c.big}.${c.small || '00'}`) : num(`0.${c.big.padStart(2, '0')}`);
        const was = num((c.reg.match(/(\d+\.\d\d)/) || [])[1]);
        const g = classify(c.dept, c.title); if (!g) { out.push({ _skip: c.title }); continue; }
        const pm = parseMech(c.label);
        const ns = (c.nut.match(/NUTRI-SCORE\s*([A-E])/i) || [])[1];
        out.push({
          store: 'Dirk', name: c.title, brand: /^1 de Beste/i.test(c.title) ? '1 de Beste' : null, bt: /^1 de Beste/i.test(c.title) ? 'huismerk' : null,
          group: g, ...priceFromMech(pm, price, was), mech: pm.mech, unit: c.sub || null,
          img: c.img ? c.img.replace(/width=\d+/, 'width=200') : undefined, url: c.href ? 'https://www.dirk.nl' + c.href : undefined,
          ns: ns || undefined, from, to,
        });
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ DEKAMARKT
  dekamarkt: {
    url: 'https://www.dekamarkt.nl/aanbiedingen',
    extract: `(doc)=>{${LEAVES}const top=leaves(doc.body).slice(0,80).join(' ');return {top,cards:[...doc.querySelectorAll('article.product__card')].map(a=>{const q=s=>{const e=a.querySelector(s);return e?e.textContent.replace(/\\s+/g,' ').trim():''};const im=a.querySelector('img');const sec=a.closest('section');const ln=a.querySelector('a[href]');return {id:a.getAttribute('data-product-id'),title:q('.title'),add:q('.addition'),chip:q('.chip'),offer:q('.prices__offer'),leaves:leaves(a.querySelector('.prices')||a),img:im&&im.getAttribute('src'),href:ln&&ln.getAttribute('href'),dept:sec?((sec.querySelector('h2,h3')||{}).textContent||''):''}})}}`,
    normalize(res, today) {
      if (!res) return [];
      const to = parseRange(res.top.toLowerCase(), today).to;
      const from = to ? addDays(to, -6) : undefined;
      const out = [], seen = new Set();
      for (const c of res.cards) {
        if (seen.has(c.id)) continue; seen.add(c.id);
        const price = num(c.offer.replace(/\s/g, ''));
        const rest = c.leaves.filter(t => /^\d+\.\d\d$/.test(t)).map(Number);
        const was = rest.length ? rest[rest.length - 1] : null;
        const dept = /weekend|voordeel|koopjes/i.test(c.dept) ? '' : c.dept;
        const g = classify(dept, c.title + ' ' + c.add); if (!g) { out.push({ _skip: c.title }); continue; }
        const pm = parseMech(c.chip + ' ' + c.leaves.join(' '));
        const unit = (c.chip.match(/^(.*?)\s*\d+,\d\d$/) || [])[1] || null;
        out.push({
          store: 'DekaMarkt', name: c.title, brand: null, bt: null, group: g,
          ...(pm.mech && /gratis|halve/.test(pm.mech) ? { price, was } : priceFromMech(pm, price, was && was > price ? was : null)),
          mech: pm.mech, unit: unit && !/^per stuk$/i.test(unit) ? unit : (c.add || null),
          img: c.img ? c.img.replace(/width=\d+/, 'width=200') : undefined,
          url: c.href ? new URL(c.href, 'https://www.dekamarkt.nl').href : 'https://www.dekamarkt.nl/aanbiedingen',
          from, to, weekend: /weekend/i.test(c.dept) || undefined,
        });
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ POIESZ
  poiesz: {
    url: 'https://webwinkel.poiesz-supermarkten.nl/aanbiedingen',
    extract: `(doc)=>{${LEAVES}const top=leaves(doc.body).slice(0,60).join(' ');const out=[];let dept='';const top2=leaves(doc.body).join(' ').match(/Geldig van [^.]{5,60}?\\d{4}/);for(const e of doc.querySelectorAll('.offer-category-block__title,.promotion-card')){if(e.matches('.offer-category-block__title')){dept=e.textContent.trim();continue}const im=e.querySelector('img.promotion-card__image__img');const a=e.querySelector('a[href]');out.push({dept,title:(e.querySelector('.promotion-card__title')||{}).textContent||'',alt:im&&im.getAttribute('alt'),img:im&&im.getAttribute('src'),href:a&&a.getAttribute('href'),leaves:leaves(e).filter(t=>!/maximum van/.test(t))})}return {top:top2?top2[0]:top,cards:out}}`,
    normalize(res, today) {
      if (!res) return [];
      const m = res.top.match(/Geldig van (\d+) (\w+) tot en met (\d+) (\w+)/i);
      const pr = m ? parseRange(`${m[1]} ${m[2].slice(0, 3)} t/m ${m[3]} ${m[4].slice(0, 3)}`, today) : {};
      const out = [], seen = new Set();
      for (const c of res.cards) {
        const name = (c.alt && c.alt.length > c.title.replace(/\.\.\.$/, '').length ? c.alt : c.title).replace(/\s*\.\.\.$/, '').replace(/\s+/g, ' ').trim();
        if (!name || seen.has(c.href || name)) continue; seen.add(c.href || name);
        const L = c.leaves.slice(1);
        const pm = parseMech(L.join(' ').replace(/(\d)\s+VOOR\s+(\d+)\s+(\d\d)\b/i, '$1 voor $2.$3'));
        let price = null, was = null;
        const dec = L.findIndex((t, i) => /^\d+$/.test(t) && /^\d\d$/.test(L[i + 1] || ''));
        if (dec >= 0) price = num(`${L[dec]}.${L[dec + 1]}`);
        const plain = L.filter(t => /^\d+\.\d\d$/.test(t)).map(Number);
        if (pm.mech && /gratis|korting/.test(pm.mech)) { price = null; was = null; } // getoonde bedragen zijn hier niet eenduidig
        else if (plain.length) was = Math.max(...plain);
        const g = classify(c.dept, name); if (!g) { out.push({ _skip: name }); continue; }
        let unit = L.find(t => /(gram|kilo|liter|ml|stuks?)\b/i.test(t) && /[a-z]/.test(t) && /\d/.test(t)) || null;
        const pi = L.findIndex(t => /^per$/i.test(t)); if (!unit && pi >= 0 && L[pi + 1]) unit = 'per ' + L[pi + 1].toLowerCase();
        const qi = L.findIndex((t, i) => /^\d+$/.test(t) && /^(GRAM|KILO|LITER|ML|STUKS?)$/i.test(L[i + 1] || '')); if (!unit && qi >= 0) unit = L[qi] + ' ' + L[qi + 1].toLowerCase();
        out.push({
          store: 'Poiesz', name, brand: /^Poiesz/i.test(name) ? 'Poiesz' : null, bt: /^Poiesz/i.test(name) ? 'huismerk' : null, group: g,
          ...priceFromMech(pm, price, was && price && was > price ? was : null), mech: pm.mech, unit,
          img: c.img ? c.img.replace(/\\/g, '/') : undefined,
          url: c.href ? new URL(c.href, 'https://webwinkel.poiesz-supermarkten.nl').href : undefined, from: pr.from, to: pr.to,
        });
      }
      return out;
    },
  },

  // ------------------------------------------------------------------ HOOGVLIET
  hoogvliet: {
    url: 'https://hoogvliet.nl/aanbiedingen',
    extract: `(doc)=>{const s=doc.getElementById('__NEXT_DATA__');if(!s)return null;const d=JSON.parse(s.textContent);return (d.props.pageProps.promotionPeriods||[]).filter(p=>/^\\d{4}-\\d+$/.test(p.weekNr)).map(p=>({weekNr:p.weekNr,validFrom:p.validFrom,validTo:p.validTo,groups:(p.groups||[]).map(g=>({name:g.name||g.title,items:(g.items||[]).map(i=>({name:i.display_name||i.name,img:i.thumbnail&&i.thumbnail.url,reg:i.price_range&&i.price_range.minimum_price&&i.price_range.minimum_price.regular_price&&i.price_range.minimum_price.regular_price.value,fin:i.price_range&&i.price_range.minimum_price&&i.price_range.minimum_price.final_price&&i.price_range.minimum_price.final_price.value,meta:i.promotion_meta_data,label:[i.discount_label_top,i.discount_label,i.discount_label_bottom].filter(x=>x!=null).join(' '),key:i.url_key||i.product_link,online:i.is_promotion_online_only,brand:i.brand}))}))}))}`,
    normalize(periods, today) {
      const out = [], seen = new Set();
      for (const p of periods || []) {
        const from = (p.validFrom ? new Date(p.validFrom) : null), to = (p.validTo ? new Date(p.validTo) : null);
        const iso = d => d && new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
        for (const gr of p.groups) {
          if (/gratis bezorging|alleen online|bloemen|kies en mix/i.test(gr.name)) continue;
          for (const it of gr.items) {
            if (it.online || seen.has(p.weekNr + it.name)) continue; seen.add(p.weekNr + it.name);
            const g = classify(gr.name, it.name); if (!g) { out.push({ _skip: it.name }); continue; }
            const m = it.meta || {};
            const pm = parseMech(m.korting_label || it.label);
            let price = num(m.promotie_prijs) ?? it.fin ?? null, was = it.reg ?? null;
            if (pm.n && /gratis|halve/.test(pm.mech)) { const unitP = price; price = Math.round(unitP * pm.pay * 100) / 100; was = Math.round(unitP * pm.n * 100) / 100; }
            else if (pm.total != null) { price = pm.total; was = it.reg ? Math.round(it.reg * pm.n * 100) / 100 : null; }
            if (was != null && price != null && was <= price) was = null;
            out.push({
              store: 'Hoogvliet', name: it.name, brand: it.brand || null, bt: null, group: g, price, was, mech: pm.mech,
              unit: /^per /i.test(m.korting_label || '') ? m.korting_label : null,
              img: it.img || undefined, url: it.key ? `https://hoogvliet.nl/${String(it.key).replace(/^\//, '')}` : 'https://hoogvliet.nl/aanbiedingen',
              from: iso(from), to: iso(to),
            });
          }
        }
      }
      return out;
    },
  },
};
