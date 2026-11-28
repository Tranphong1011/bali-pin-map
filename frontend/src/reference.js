// Styling + filtering for "Reference" places (popular Google Maps places)

// Light → dark: low → high rating & review count
const SCALE = ['#fecdd3', '#fda4af', '#fb7185', '#e11d48', '#9f1239', '#4c0519'];

const clamp = (x) => Math.max(0, Math.min(1, x));

/** 0..1 — half rating (4.0 → 5.0), half review count (1k → 30k, log scale). */
export function refScore(p) {
  const r = clamp((p.rating - 4) / 1);
  const v = clamp((Math.log10(p.review_count) - 3) / (Math.log10(30000) - 3));
  return 0.5 * r + 0.5 * v;
}

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function refColor(score) {
  const x = clamp(score) * (SCALE.length - 1);
  const i = Math.min(Math.floor(x), SCALE.length - 2);
  const t = x - i;
  const a = hexToRgb(SCALE[i]);
  const b = hexToRgb(SCALE[i + 1]);
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * t));
  return `rgb(${c.join(',')})`;
}

export const refRadius = (score) => 6 + score * 6;
export const REF_GRADIENT = `linear-gradient(90deg, ${SCALE.join(', ')})`;

export const BUCKETS = [
  { id: 'all', label: 'All' },
  { id: 'nature', label: '🌿 Nature', re: /beach|waterfall|park|hik|view|rice|lake|mountain|volcano|cliff|island|scenic|garden|forest|spring|cave|bay|nature|swing/i },
  { id: 'temple', label: '🛕 Temples', re: /temple|shrine|pura|church|mosque|religious|monastery/i },
  { id: 'club', label: '🍹 Beach clubs', re: /beach club|night ?club|lounge|bar\b|pub/i },
  { id: 'food', label: '🍜 Food & drink', re: /restaurant|cafe|café|coffee|bakery|warung|food|steak|pizza|sushi|bistro|eatery|diner|brunch|grill|bbq|seafood|dessert|ice cream|juice|tea house|deli|buffet|bar & grill/i },
  { id: 'sights', label: '📸 Sights', re: /attraction|museum|gallery|palace|monument|zoo|market|cultural|theater|theatre|landmark|historical|art|sanctuary|safari|water park|amusement|tour/i },
  { id: 'cinema', label: '🎬 Cinema' }, // showtimes from /api/cinema/, not Google places
  { id: 'stay', label: '🛏️ Stays', re: /hotel|hostel|resort|villa|guest ?house|homestay|\binn\b|lodg|bungalow|accommodation|apartment|glamping|motel|bed & breakfast|cottage|losmen/i },
];

// Matching priority differs from display order: "Beach club" must not land in Nature,
// and "Resort hotel" / "Apartment" must land in Stays before anything else
const MATCH_ORDER = ['club', 'stay', 'temple', 'food', 'nature', 'sights'].map((id) => BUCKETS.find((b) => b.id === id));

// Cuisines inside "Food & drink". Google's category is the strongest signal ("Thai restaurant");
// many places are only "Restaurant", so the name is tried next ("Warung …", "… Ramen").
// Order matters: the first match wins (e.g. "Ikan bakar" → Local before Seafood).
const CUISINE_RULES = [
  ['japanese', /japanese|sushi|ramen|yakiniku|gyudon|izakaya|teppanyaki|udon|tempura|omakase/i,
    /sushi|ramen|izakaya|yakiniku|teppanyaki|udon|tempura|omakase|katsu|donburi|japanese|tokyo|osaka|kyoto|\bsake\b|yakitori|gyoza|robata/i],
  ['korean', /korean/i, /korean|bibimbap|gogi|seoul|hansik|kimchi|\bk-?bbq\b|bulgogi|samgyeop/i],
  ['thai', /\bthai\b/i, /\bthai\b|tom yum|pad thai|bangkok|siam/i],
  ['vietnamese', /vietnam/i, /vietnam|\bpho\b|phở|banh mi|bánh|saigon|hanoi|\bviet\b/i],
  ['chinese', /chinese|dim sum|hot pot|taiwanese|cantonese|szechuan|sichuan|dumpling|wok/i,
    /dim sum|dumpling|hot ?pot|chinese|szechuan|sichuan|cantonese|peking|xiao long|\bbao\b|\bwok\b|noodle house|taiwan|hong ?kong/i],
  ['indian', /indian|gujarati|nepal|pakistani|sri lankan/i, /indian|curry house|tandoor|masala|biryani|nepal|bombay|mumbai|delhi|punjab/i],
  ['local', /balinese|indonesian|javanese|padang|nasi|satay|ikan bakar|soto|bakso|betawi|sundanese|manadonese|lombok/i,
    /warung|warteg|babi guling|bebek|\bnasi\b|\bsate\b|satay|betutu|padang|\bmie\b|bakso|soto|lalapan|ikan bakar|sambal|\bayam\b/i],
  ['seafood', /seafood|fish restaurant/i, /seafood|\bfish\b|lobster|oyster/i],
  ['asian', /asian|malaysian|singapore|filipino|burmese|cambodian|laotian|mongolian|halal/i,
    /asian|malay|singapore|penang|laksa|hawker|filipino|burmese|khmer/i],
  ['western', /italian|pizza|mediterranean|mexican|french|greek|spanish|tapas|steak|burger|american|western|german|swedish|peruvian|latin|taco|burrito|bistro|grill|bbq|barbecue|middle eastern|turkish|kebab|georgian|caucasian|arab/i,
    /pizza|pizzeria|trattoria|osteria|italian|taco|burger|steak|bistro|brasserie|grill|mexican|cantina|greek|mediterranean|french|tapas|bbq/i],
  ['cafe', /cafe|café|coffee|bakery|dessert|ice cream|juice|tea house|brunch|breakfast|chocolate|sundae|gelato/i,
    /coffee|cafe|café|bakery|gelato|espresso|roaster|brunch|kopi/i],
];

export const CUISINES = [
  { id: 'all', label: 'All food' },
  { id: 'local', label: '🍛 Local · Bali/Indo' },
  { id: 'thai', label: '🌶️ Thai' },
  { id: 'japanese', label: '🍣 Japanese' },
  { id: 'korean', label: '🥢 Korean' },
  { id: 'vietnamese', label: '🍜 Vietnamese' },
  { id: 'chinese', label: '🥟 Chinese' },
  { id: 'indian', label: '🫓 Indian' },
  { id: 'asian', label: '🥡 Other Asian' },
  { id: 'seafood', label: '🦐 Seafood' },
  { id: 'western', label: '🍝 Western' },
  { id: 'cafe', label: '☕ Cafés & bakeries' },
  { id: 'other', label: 'Other' },
];

const cuisineCache = new Map();
/** Cuisine id of a food place (see CUISINES), or 'other'. */
export function cuisineOf(p) {
  const key = `${p.name}|${p.category}`;
  if (cuisineCache.has(key)) return cuisineCache.get(key);
  const hit = CUISINE_RULES.find(([, cat]) => cat.test(p.category || ''))
    || CUISINE_RULES.find(([, , name]) => name.test(p.name || ''));
  const id = hit ? hit[0] : 'other';
  cuisineCache.set(key, id);
  return id;
}

/** First matching bucket id, or 'other'. */
export function bucketOf(category) {
  for (const b of MATCH_ORDER) {
    if (b.re.test(category || '')) return b.id;
  }
  return 'other';
}
