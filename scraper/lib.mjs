// Gedeelde hulpfuncties: getallen, acties, datums en productgroepen.

export const num = s => {
  if (s == null) return null;
  const m = String(s).replace(/\s/g, '').replace(',', '.').match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Math.round(parseFloat(m[1]) * 100) / 100 : null;
};

export const eur = v => v.toFixed(2).replace('.', ',');

// Actietekst naar het formaat van de app. Geeft {mech, n, free} of {}.
export function parseMech(t) {
  if (!t) return {};
  const s = String(t).replace(/\s+/g, ' ').trim();
  let m;
  if ((m = s.match(/(\d+)\s*\+\s*(\d+)\s*gratis/i))) return { mech: `${m[1]}+${m[2]} gratis`, n: +m[1] + +m[2], pay: +m[1] };
  if (/2e\s*(?:voor\s*de\s*)?halve\s*prijs/i.test(s)) return { mech: '2e halve prijs', n: 2, pay: 1.5 };
  if ((m = s.match(/(\d+)\s*(?:voor|for)\s*€?\s*(\d+[.,]\d{2})/i))) return { mech: `${m[1]} voor €${eur(num(m[2]))}`, n: +m[1], total: num(m[2]) };
  if ((m = s.match(/(\d+)\s*%\s*korting/i)) || (m = s.match(/^-\s*(\d+)\s*%$/))) return { mech: `${m[1]}% korting`, pct: +m[1] };
  return {};
}

const MON = { jan: 1, feb: 2, mrt: 3, maa: 3, apr: 4, mei: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dec: 12 };
// "wo 2 t/m di 8 dec", "30/11 - 06/12", "t/m di 8 december" → {from,to} als ISO-datums
export function parseRange(t, today) {
  if (!t) return {};
  const s = String(t).toLowerCase();
  const y = today.getFullYear();
  const iso = (d, mo) => {
    let yy = y;
    if (mo < today.getMonth() + 1 - 6) yy = y + 1; // jaarwisseling
    if (mo > today.getMonth() + 1 + 6) yy = y - 1;
    return `${yy}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  let m;
  if ((m = s.match(/(\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})/))) return { from: iso(+m[1], +m[2]), to: iso(+m[3], +m[4]) };
  if ((m = s.match(/(\d{1,2})\s*([a-z]{3})?[a-z]*\s*t\/m\s*[a-z]*\s*(\d{1,2})\s*([a-z]{3})/))) {
    const mo2 = MON[m[4]], mo1 = m[2] && MON[m[2]] ? MON[m[2]] : mo2;
    return { from: iso(+m[1], mo1), to: iso(+m[3], mo2) };
  }
  if ((m = s.match(/t\/m\s*[a-z]*\s*(\d{1,2})\s*([a-z]{3})/))) return { to: iso(+m[1], MON[m[2]]) };
  return {};
}

export const isoDate = d => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return p;
};

// Productgroepen van de app. Eerst de afdeling van de winkel, dan de naam.
const SKIP = /non-food|hema\b|bloemen|bloemstuk|\bplant(en)?\b|kerstbo(om|men)|speelgoed|kleding|mode|pantoffel|legging|sokken|wonen|elektr|klussen|tuin|non[- ]?food|koopjesmarkt|gadget|sterretjes|vuurwerk|cadeaukaart|puzzel|spel(len)?\b|kaars|decoratie/i;
const DEPT = [
  [/sint|kerst|feest|pakjesavond|gourmet/i, 'feest'],
  [/vleeswaren|beleg|broodbeleg/i, 'brood'],
  [/slijterij|bier|wijn|alcohol|gedistilleerd/i, 'alcohol'],
  [/diepvries/i, 'diepvries'],
  [/aardappel|groente|fruit/i, 'groente'],
  [/maaltijd|salade|tapas|kant-en-klaar|gemak/i, 'maaltijd'],
  [/kaas|zuivel|eieren|boter|toetje/i, 'zuivel'],
  [/vlees|vis\b|vega|kip|gevogelte|slager/i, 'vlees'],
  [/brood|bakkerij|beleg|ontbijt/i, 'brood'],
  [/snoep|chocolade|chips|noten|zoutjes|snack|koek|borrel/i, 'snoep'],
  [/frisdrank|sap|water|dranken/i, 'drank'],
  [/koffie|thee|voorraad|pasta|rijst|soep|saus|conserv|wereld|olie|kruiden|houdbaar/i, 'voorraad'],
  [/huishoud|drogist|verzorging|baby|kind|huisdier|dier|gezondheid|schoonmaak|was/i, 'huishouden'],
];
const NAME = [
  [/\b0[.,]0\b|alcoholvrij|0,0%|0\.0%/i, 'drank'],
  [/\b(hertog jan|heineken|grolsch|amstel|bavaria|jupiler|leffe|affligem|la chouffe|corona|desperados|kornuit|warsteiner|palm|duvel|brand|texels|grimbergen|birra moretti|kasteel|westmalle|la trappe|hoegaarden|peroni|stella artois|budweiser|bacardi|jägermeister|baileys|martini|campari|aperol|smirnoff|absolut|jameson|ballantine|johnnie walker|chivas|bols|de kuyper|schipperbitter|beerenburg)\b/i, 'alcohol'],
  [/(bier|punch|primitivo|chablis|brunello|emilion|pomerol|bordeaux|riesling|tinto|chianti|m[ée]diterran[ée]e blanc|\b(pils|wijn|prosecco|cava|champagne|whisk(e)?y|wodka|vodka|rum|gin|jenever|likeur|radler|tripel|ipa|weizen|rosé|merlot|chardonnay|sauvignon|cabernet|glühwein|port|sherry|cider|breezer|stout)\b)/i, 'alcohol'],
  [/kruidnoten|pepernoten|speculaas|chocoladeletter|taai[- ]?taai|banketstaaf|marsepein|kerststol|stol\b|oliebol/i, 'feest'],
  [/\b(old amsterdam|beemster|leerdammer|gouda|brie|camembert|mozzarella|parmigiano|feta|président|milner|kerrygold|campina|optimel|danone|alpro|arla|zuivelhoeve|melkunie|yakult|vifit)\b/i, 'zuivel'],
  [/\b(ijs|ijsstam|ijstaart|magnum|mora|iglo|aviko|mccain|lamb weston|ben & jerry|viennetta|friet|patat|kroket|bitterbal|diepvries)\b/i, 'diepvries'],
  [/(appel|peer|peren|bieten|pepers?\b|kool\b|spitskool|banaan|bananen|mandarijn|sinaasappel|druif|druiven|bessen|kiwi|mango|ananas|meloen|aardbei|tomaat|tomaten|komkommer|paprika|sla\b|spinazie|broccoli|bloemkool|wortel|winterpeen|ui(en)?\b|prei|courgette|aubergine|champignon|spruit|boerenkool|andijvie|pompoen|avocado|aardappel|kriel|groente|fruit)/i, 'groente'],
  [/(gehakt|kip|filet|biefstuk|varken|rund|lams|worst|schnitzel|hamburger|spek|shoarma|zalm|vis|garnalen|tonijn|kibbeling|lekkerbek|haring|maatjes|stoofvlees|balletjes|soepvlees|kipfilet|kalkoen|wild\b|eend|vega|vleesvervanger|entrecote|ribeye|steak|rollade|gyros|drumstick|saté|spareribs|lapjes|burger|saucijs|slavink|gourmet)/i, 'vlees'],
  [/(kaas|goudse|camembert|chocomel|fristi|dessert\b|grand dessert|melk|yog(h)?urt|skyr|kwark|vla\b|boter|eieren|room|toetje|zuivel)/i, 'zuivel'],
  [/(brood|bruin\b|boerenbruin|scones?|flakes|baguette|carpaccio|focaccia|ciabatta|pistolet|bol(len)?\b|croissant|vleeswaren|ham\b|salami|cervelaat|leverworst|boterhamworst|beschuit|cracker|pindakaas|hagelslag|jam\b|honing|ontbijt|muesli|cornflakes|vlokken|havermout|overnight oats|sandwich spread|bagel)/i, 'brood'],
  [/(pizza|lasagne|maaltijd|wereldgerecht|gyoza|ravio|calzone|wellington|big american|salade|soep\b|quiche|sushi|wrap|ovenschotel|stamppot|tapas|schiacciat|noodles|bami|nasi|verspakket)/i, 'maaltijd'],
  [/(chips|nootjes|noten|amandel|toffifee|mini-bites|oreo|schuimpjes|fondant|panettone|tulband|dessertrol|bakartikelen|bladgoud|pinda|chocolade|snoep|koek|biscuit|drop|gum|reep|cookie|muffin|donut|gebak|taart|cake|florentine|snack|popcorn|look-o-look|haribo|m&m|celebrations|tony)/i, 'snoep'],
  [/(cola|fanta|sprite|pepsi|7-?up|sisi|rivella|royal club|frisdrank|sap\b|smoothie|shot|limonade|ice ?tea|lipton|water\b|spa\b|chaudfontaine|siroop|slimpie|karvan|energy|red bull|monster|yfood|drinkontbijt|appelsientje|dubbelfrisss|taksi|innocent|oasis|hero)/i, 'drank'],
  [/(koffie|thee|nesquik|cacao|clipper|pickwick|pasta|spaghetti|rijst|noodle|saus|ketchup|mayonaise|olie|kruiden|bouillon|conserven|bonen|soep in|honig|knorr|unox|conimex|santa maria|maggi|faja lobi|nescafé|dolce gusto|senseo|douwe egberts|bloem\b|tarwebloem|suiker|meel|hak\b|go-tan|calvé|remia)/i, 'voorraad'],
  [/(wasmiddel|wasverzachter|lenor|robijn|omo|ariel|biotex|dreft|finish|sun\b|toiletpapier|kleenex|page\b|edet|tena|always|pampers|zwitsal|andrélon|dove|axe|rexona|nivea|afvalzakken|luchtverfris|vochtvanger|pods|toiletblok|maandverband|inlegkruisjes|cif\b|andy\b|kneipp|batterij|dierensnack|kattensnack|hondensnack|pets unlimited|rosewood|keukenpapier|tandpasta|toilet ?papier|handzeep|zeep\b|bleek|colgate|elmex|vanish|hg\b|shampoo|douche|deo|luier|schoonmaak|afwas|vaatwas|kattenvoer|hondenvoer|reiniger)/i, 'huishouden'],
];
export function classify(dept, name) {
  let d = dept || ''; const n = name || '';
  if (/gekoeld en diepvries|overige aanbiedingen/i.test(d)) { for (const [re, g] of NAME) if (re.test(n)) return g; if (/overige/i.test(d)) d = ''; }
  if (SKIP.test(d) || SKIP.test(n)) return null;
  for (const [re, g] of NAME.slice(0, 2)) if (re.test(n)) return g; // alcohol/alcoholvrij gaat altijd voor
  for (const [re, g] of DEPT) if (re.test(d)) return g;
  for (const [re, g] of NAME) if (re.test(n)) return g;
  return null; // onbekend: liever weglaten dan verkeerd indelen (komt in het rapport)
}

// Huismerk / A-merk aan de hand van een lijst huismerken per winkel
export function brandType(brand, house) {
  if (!brand) return null;
  return house.some(h => brand.toLowerCase().startsWith(h.toLowerCase())) ? 'huismerk' : 'A-merk';
}
