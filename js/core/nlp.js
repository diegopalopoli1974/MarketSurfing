// "Servicio IA" de CU-06 implementado como intérprete LOCAL de texto coloquial (sin enviar datos a la nube).
// Extrae producto, precio, promoción y estado de stock con un nivel de confianza.
import * as Cat from '../data/catalog.js';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '');

const STOP = new Set('de del la el los las en con sin y a al un una por para que esta estan hay no x lt kg gr g ml cc'.split(' '));
const ISSUERS = ['mercado pago', 'modo', 'cuenta dni', 'naranja x', 'uala', 'banco nacion', 'galicia', 'santander', 'bbva', 'provincia', 'macro', 'visa', 'mastercard', 'american express', 'efectivo'];

function parseAmount(s) {
  // "1.890,50" | "1890" | "1,890" | "1.890"
  let t = s.replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const WORD_NUM = { cien: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900 };
function spokenThousands(t) {
  // "mil ochocientos" / "dos mil quinientos" (dictado sin dígitos)
  const m = t.match(/\b(?:(\d+|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+)?mil(?:\s+(cien|doscientos|trescientos|cuatrocientos|quinientos|seiscientos|setecientos|ochocientos|novecientos))?(?:\s+(\d{1,2}))?\b/);
  if (!m) return null;
  const units = { un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
  const k = m[1] ? Number(m[1]) || units[m[1]] || 1 : 1;
  return k * 1000 + (m[2] ? WORD_NUM[m[2]] : 0) + (m[3] ? Number(m[3]) : 0);
}

export function interpret(text) {
  const raw = String(text || '').slice(0, 600);
  const t = norm(raw);
  const out = { text: raw, product: null, alternatives: [], price: null, promo: null, issuer: null, stock: null, confidence: 0, notes: [] };

  // Stock
  if (/\b(no hay|sin stock|agotad[oa]s?|faltante|no queda|no quedan|vaci[oa]|no tienen|falta|no tiene)\b/.test(t)) out.stock = 'out';
  else if (/\b(hay stock|en stock|hay bastante|lleno|hay mucho|disponible)\b/.test(t)) out.stock = 'ok';

  // Promociones
  let m;
  if ((m = t.match(/\b(\d)\s*x\s*(\d)\b/)) && Number(m[1]) > Number(m[2])) out.promo = { type: 'nxm', n: Number(m[1]), m: Number(m[2]), label: `${m[1]}x${m[2]}` };
  else if ((m = t.match(/\b(?:2da|segunda|2a)\s*(?:unidad)?\s*(?:al|a)\s*(\d{1,3})\s*%?/))) out.promo = { type: 'second', pct: Number(m[1]), label: `2da unidad al ${m[1]} %` };
  else if ((m = t.match(/\b(\d{1,2})\s*(?:%|por ciento)\s*(?:off|de descuento|descuento|menos)?/))) out.promo = { type: 'pct', pct: Number(m[1]), label: `${m[1]} % de descuento` };
  for (const iss of ISSUERS) if (t.includes(iss)) out.issuer = iss;
  if (out.promo && out.issuer) out.promo.label += ` con ${out.issuer}`;

  // Precio: primero "$ 1.890" o "1.890 pesos"; si no, un número grande que no sea presentación ni promo
  const cleaned = t.replace(/\b\d\s*x\s*\d\b/g, ' ').replace(/\b\d{1,3}\s*(%|por ciento)/g, ' ').replace(/\b(2da|segunda)\s*(unidad)?\s*(al|a)\s*\d+/g, ' ');
  if ((m = cleaned.match(/\$\s*([\d.,]+)/)) || (m = cleaned.match(/([\d.,]+)\s*(?:pesos|mangos)\b/)) || (m = cleaned.match(/\b(?:a|sale|cuesta|esta|precio|vale)\s+(?:a\s+)?\$?\s*([\d.,]{3,})/))) out.price = parseAmount(m[1]);
  if (out.price == null) {
    const nums = [...cleaned.matchAll(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{3,7}(?:,\d{1,2})?)(?![\d.,]*\s*(?:g|gr|grs|gramos|kg|kilo|kilos|ml|cc|l|lt|lts|litro|litros|u|unidades|m|metros)\b)/g)].map((x) => parseAmount(x[1])).filter((n) => n && n >= 50);
    if (nums.length) out.price = Math.max(...nums);
  }
  if (out.price == null) out.price = spokenThousands(cleaned);

  // Producto: puntaje por marca, nombre genérico y presentación
  const tokens = new Set(t.split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)));
  const scored = [];
  for (const p of Cat.products()) {
    let score = 0;
    const brand = norm(p.brand);
    if (brand !== 'sin marca' && t.includes(brand)) score += 4;
    const gWords = norm(p.genericName).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
    const hit = gWords.filter((w) => tokens.has(w) || [...tokens].some((tk) => tk.length > 3 && (tk.startsWith(w.slice(0, 5)) || w.startsWith(tk.slice(0, 5))))).length;
    score += hit * 2;
    if (hit && hit === gWords.length) score += 1;
    const pres = norm(p.presentation).replace(/\s/g, '');
    if (pres && t.replace(/\s/g, '').includes(pres)) score += 1;
    if (score > 0) scored.push({ p, score });
  }
  scored.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name));
  if (scored.length) {
    out.product = scored[0].p;
    out.alternatives = scored.slice(1, 5).map((x) => x.p);
    const top = scored[0].score;
    const second = scored[1]?.score ?? 0;
    let c = Math.min(1, top / 7);
    if (top === second) c *= 0.6; // ambiguo
    if (out.price == null && out.stock !== 'out') c *= 0.6;
    out.confidence = Math.round(c * 100) / 100;
  }
  if (!out.product) out.notes.push('No se reconoció el producto');
  if (out.price == null && out.stock !== 'out') out.notes.push('No se reconoció el precio');
  return out;
}

// ---------- CU-06: extracción de un aporte completo (varios productos, promociones de medios de pago y problemas) ----------
const DAY_WORDS = [
  ['domingo', 0],
  ['lunes', 1],
  ['martes', 2],
  ['miercoles', 3],
  ['jueves', 4],
  ['viernes', 5],
  ['sabado', 6],
];
const PROBLEM_RE = /\b(sucio|sucia|cerrad[oa]|no funciona|rota?|sin precio|no tiene precio|no respetan?|no aplica(?:n)?|no coincide|mal etiquetad[oa]|vencid[oa]s?|cola|demora|maltrato|no aceptan|no anda)\b/;
const ISSUER_NAMES = { 'mercado pago': 'Mercado Pago', modo: 'MODO', 'cuenta dni': 'Cuenta DNI', 'naranja x': 'Naranja X', uala: 'Ualá', 'banco nacion': 'Banco Nación', galicia: 'Galicia', santander: 'Santander', bbva: 'BBVA', provincia: 'Banco Provincia', macro: 'Macro', efectivo: 'Efectivo' };

/** Días mencionados («jueves», «lunes a viernes», «fines de semana»); null = todos. */
export function parseDays(text) {
  const t = norm(text);
  let m;
  if (/\bfines? de semana\b/.test(t)) return [0, 6];
  if ((m = t.match(/\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)s?\s+a(?:l)?\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo)s?\b/))) {
    const a = DAY_WORDS.find((d) => d[0] === m[1])[1];
    const b = DAY_WORDS.find((d) => d[0] === m[2])[1];
    const out = [];
    for (let d = a; ; d = (d + 1) % 7) {
      out.push(d);
      if (d === b || out.length > 7) break;
    }
    return out;
  }
  const found = DAY_WORDS.filter(([w]) => new RegExp(`\\b${w}s?\\b`).test(t)).map(([, d]) => d);
  return found.length ? found : null;
}

/** Fecha de fin de vigencia informada («hasta el 31/12», «válido hasta 15-01-2027»). */
export function parseUntil(text, today = new Date()) {
  const m = norm(text).match(/\b(?:hasta|vigente hasta|valido hasta|vence)\s+(?:el\s+)?(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
  if (!m) return null;
  let y = m[3] ? Number(m[3]) : today.getFullYear();
  if (y < 100) y += 2000;
  const d = new Date(y, Number(m[2]) - 1, Number(m[1]), 12);
  if (!m[3] && d < today) d.setFullYear(d.getFullYear() + 1);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseCap(t) {
  const m = t.match(/\b(?:tope|reintegro maximo|maximo de reintegro|hasta \$)\s*(?:de\s*)?\$?\s*([\d.,]{3,})/);
  if (!m) return null;
  const v = parseAmount(m[1]);
  return v && v > 0 ? v : null;
}

/**
 * Extrae del texto (dictado, escrito o leído de un cartel por OCR) los datos estructurados del aporte:
 * items [{ product, alternatives, price, promo, stock, confidence }], payPromos [{ issuer, pct, cap, capPeriod, days, until }],
 * problems [texto], days, until y la confianza global.
 */
export function extractAporte(text) {
  const raw = String(text || '').slice(0, 2000);
  const segments = raw
    .split(/\n|;|\.(?=\s|$)|\s+(?:y tambien|tambien|ademas)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  const out = { text: raw, items: [], payPromos: [], problems: [], days: parseDays(raw), until: parseUntil(raw), confidence: 0 };
  for (const seg of segments) {
    const t = norm(seg);
    const r = interpret(seg);
    const pct = t.match(/\b(\d{1,2})\s*(?:%|por ciento)/);
    const issuerKey = Object.keys(ISSUER_NAMES).find((k) => t.includes(k));
    const isPayPromo = issuerKey && pct && (!r.product || r.confidence < 0.5 || /\b(reintegro|descuento|ahorro|devolucion)\b/.test(t)) && !(r.product && r.price);
    if (isPayPromo) {
      out.payPromos.push({ issuer: ISSUER_NAMES[issuerKey], pct: Number(pct[1]), cap: parseCap(t), capPeriod: /\bpor mes|mensual\b/.test(t) ? 'mes' : /\bpor semana|semanal\b/.test(t) ? 'semana' : 'compra', days: parseDays(seg) || out.days, until: parseUntil(seg) || out.until, mode: /\breintegro|devolucion\b/.test(t) ? 'reintegro' : 'caja' });
      continue;
    }
    if (r.product && (r.price != null || r.stock || r.promo) && r.confidence >= 0.3) {
      if (r.promo && r.issuer) r.promo = null; // la promoción bancaria no es del comercio
      out.items.push({ product: r.product, alternatives: r.alternatives, price: r.price, promo: r.promo, stock: r.stock, confidence: r.confidence });
      continue;
    }
    if (PROBLEM_RE.test(t)) out.problems.push(seg.slice(0, 160));
  }
  const confs = out.items.map((i) => i.confidence);
  out.confidence = confs.length ? Math.min(...confs) : out.payPromos.length || out.problems.length ? 1 : 0;
  return out;
}

/** Emparejamiento de una línea de ticket o cartel: por código de barras o, si no lo hay, por similitud de la descripción. */
export function matchLine(desc) {
  const code = String(desc || '').match(/\b(\d{8}|\d{12,14})\b/);
  if (code && Cat.product(code[1])) return { product: Cat.product(code[1]), by: 'código de barras', confidence: 1 };
  const r = interpret(desc);
  return r.product && r.confidence >= 0.45 ? { product: r.product, by: 'similitud de la descripción', confidence: r.confidence } : { product: null, by: null, confidence: 0 };
}
