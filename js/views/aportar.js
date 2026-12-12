// CU-06 Aportar Datos de Mercado (Colaborador nivel 1 o superior; la carga manual, nivel 2 o Administrador).
// Canales: voz o texto, foto de cartel, ticket de compra (A-1, sin geocerca) y carga manual (A-2).
// Todos terminan en el mismo tramo: 9 revisar y confirmar · 10 validar (A-3 / E-3) · 11 registrar · 12 resultado.
import { h, icon, clear } from '../ui/dom.js';
import { pageHeader, card, empty, toast, steps, field, setBusy, confirmDialog, chip } from '../ui/components.js';
import { pickProduct } from '../ui/picker.js';
import { HELP } from '../ui/help.js';
import * as UD from '../core/userdata.js';
import * as Cat from '../data/catalog.js';
import * as Geo from '../core/geo.js';
import * as OCR from '../core/ocr.js';
import * as PR from '../core/promos.js';
import { extractAporte, matchLine } from '../core/nlp.js';
import { money, volumeCost, DAYS } from '../core/engine.js';
import { dayKey, PAYMENT_ISSUERS } from '../data/demo-seed.js';
import { session, addPoints, POINT_RULES, collabLevel } from '../app/session.js';
import { storePicker, chainForm, storeForm, productForm, priceForm } from './catalog.js';
import { promoForm, validatePromo } from './promoadmin.js';

export const GEOFENCE_M = 150; // RF-14: radio que contempla la imprecisión del GPS bajo techo
const RANGE_MIN = 0.4; // paso 10: rango plausible entre el 40 % y el 250 % del precio de referencia
const RANGE_MAX = 2.5;
const DEFAULT_VALIDITY_DAYS = 7;
const PROMO_OPTIONS = ['2x1', '3x2', '4x3', '2da al 50 %', '2da al 70 %', '2da al 80 %', '10 %', '15 %', '20 %', '25 %', '30 %', '35 %', '40 %'];
const CHANNELS = [
  { value: 'voz', label: 'Voz o texto', icon: 'mic', tip: 'Dictá o escribí lo que ves: precios, stock, promociones o problemas de la sucursal' },
  { value: 'cartel', label: 'Foto de cartel', icon: 'camera', tip: 'Fotografiá un cartel de precios o de promociones (también de bancos y billeteras)' },
  { value: 'ticket', label: 'Ticket de compra', icon: 'ticket', tip: 'Cargá el ticket de tu compra: precios verificados y tu historial personal' },
  { value: 'manual', label: 'Carga manual', icon: 'store', tip: 'Cadenas, sucursales, productos, marcas, precios y promociones (Colaborador nivel 2 y Administrador)', level: 2 },
];
const MANUAL_WHAT = [
  ['cadena', 'Cadena', 'store'],
  ['sucursal', 'Sucursal', 'pin'],
  ['producto', 'Producto o marca', 'layers'],
  ['precio', 'Precio', 'ticket'],
  ['promo-store', 'Promoción del comercio', 'star'],
  ['promo-payment', 'Promoción de medio de pago', 'card'],
];

const plusDays = (n) => dayKey(new Date(Date.now() + n * 86400000));

function parsePromoOption(v) {
  let m;
  if (!v) return null;
  if ((m = v.match(/^(\d)x(\d)$/))) return { type: 'nxm', n: +m[1], m: +m[2], label: v };
  if ((m = v.match(/^2da al (\d+)/))) return { type: 'second', pct: +m[1], label: `2da unidad al ${m[1]} %` };
  m = v.match(/^(\d+)/);
  return m ? { type: 'pct', pct: +m[1], label: `${m[1]} % de descuento` } : null;
}
const promoOptionOf = (p) => (!p ? '' : p.type === 'nxm' ? `${p.n}x${p.m}` : p.type === 'second' ? `2da al ${p.pct} %` : `${p.pct} %`);
const mechFields = (p) => ({ type: p.type, ...(p.n ? { n: p.n, m: p.m } : {}), ...(p.pct ? { pct: p.pct } : {}), minQty: p.type === 'nxm' ? p.n : p.type === 'second' ? 2 : 1 });

async function referencePrice(storeId, product) {
  const cur = await Cat.currentPrice(storeId, product.id);
  if (cur) return cur.price;
  const hist = (await Cat.historyForProduct(product.id)).filter((x) => x.storeId === storeId);
  return hist.at(-1)?.price || product.basePrice || null;
}
const outOfRange = (price, ref) => price && ref && (price < ref * RANGE_MIN || price > ref * RANGE_MAX);

export async function render({ query }) {
  if (collabLevel() < 1)
    return h(
      'div',
      { class: 'page' },
      pageHeader('Aportar datos', { help: HELP.aportar }),
      empty('shield', 'Función para Colaboradores', 'Para aportar datos tenés que ser Colaborador nivel 1: elegí la sección «Colaboración» de tu perfil y aceptá el rol.', h('a', { class: 'btn btn-primary', href: '#/perfil?s=colaboracion' }, 'Ir a «Colaboración»')),
      steps('CU-06 · precondición')
    );
  const simulate = !!UD.get('profile').prefs.simulatePresence;
  const stage = h('div');
  const root = h(
    'div',
    { class: 'page' },
    pageHeader('Aportar datos', { subtitle: 'Precios, stock, promociones y problemas de las sucursales', help: HELP.aportar }),
    simulate ? h('p', { class: 'notice warn' }, icon('alert'), 'Presencia simulada activa (modo demostración): no se valida el GPS y los aportes desde la sucursal no suman puntos.') : null,
    stage,
    steps('CU-06 · pasos 1–12 · A-1 · A-2 · A-3 · E-1 · E-2 · E-3')
  );
  const show = (...els) => {
    clear(stage).append(...els);
    window.scrollTo(0, 0);
  };

  // ---------- Paso 1: sucursal y canal ----------
  const step1 = (preStore = null, preChannel = null) => {
    let store = preStore || (query.get('sucursal') ? Cat.store(query.get('sucursal')) : null);
    let channel = preChannel || query.get('canal') || 'voz';
    const chBox = h('div', { class: 'channel-grid' });
    const drawChannels = () => {
      clear(chBox);
      for (const c of CHANNELS) {
        const disabled = (c.level || 1) > collabLevel();
        chBox.append(h('button', { type: 'button', class: ['channel', channel === c.value && 'active'], disabled, 'aria-pressed': channel === c.value ? 'true' : 'false', 'data-tip': disabled ? 'Requiere Colaborador nivel 2 (lo asigna el Administrador)' : c.tip, onclick: () => ((channel = c.value), drawChannels(), (storeHint.textContent = channel === 'manual' ? 'Opcional en la carga manual: se usa para precargar los formularios.' : '')) }, icon(c.icon, { size: 22 }), h('span', {}, c.label)));
      }
    };
    drawChannels();
    const storeHint = h('small', { class: 'hint' });
    const err = h('p', { class: 'form-error', role: 'alert' });
    show(
      card(
        h('h2', { class: 'h3' }, '1. Elegí la sucursal y el canal'),
        field('Sucursal', storePicker((s) => (store = s), store)),
        storeHint,
        field('Canal', chBox),
        err,
        h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary btn-lg', onclick: () => {
          err.textContent = '';
          if (!store && channel !== 'manual') return (err.textContent = 'Elegí la sucursal');
          if (channel === 'ticket') return captureTicket(store); // A-1: sin validar presencia
          if (channel === 'manual') return manualChoose(store); // A-2
          validatePresence(store, channel); // pasos 2–4
        } }, 'Continuar'))
      )
    );
  };

  // ---------- Pasos 2–4: geocerca de 150 m (sólo GPS) ----------
  const validatePresence = async (store, channel) => {
    show(card(h('p', {}, `Verificando que estés en ${store.name}…`), h('div', { class: 'spinner' }), steps('CU-06 · pasos 2–4')));
    if (!simulate) {
      let p;
      try {
        p = await Geo.gpsPosition({ highAccuracy: true, timeout: 20000 }); // pasos 2–3 (el dispositivo asiste con redes Wi-Fi)
      } catch (e) {
        return outside(store, channel, e.message);
      }
      const d = Geo.distanceKm(p, store) * 1000;
      const acc = p.accuracy;
      p = null; // paso 4: las coordenadas se descartan (RNF-03)
      if (acc > GEOFENCE_M) return outside(store, channel, `La precisión de la ubicación es insuficiente (±${Math.round(acc)} m). Acercate a la entrada o activá el Wi-Fi para mejorarla.`);
      if (d > GEOFENCE_M) return outside(store, channel, `Estás a unos ${d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`} de la sucursal: no podés aportar desde fuera de ella.`);
    }
    if (channel === 'cartel') captureCartel(store);
    else captureVoice(store);
  };

  // E-1: fuera de la geocerca o precisión insuficiente → el caso de uso termina
  const outside = (store, channel, msg) =>
    show(card(h('div', { class: 'banner bad' }, icon('alert'), h('div', {}, h('strong', {}, 'No podés aportar desde fuera de la sucursal'), h('span', {}, msg))), h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => step1() }, 'Terminar'), h('button', { class: 'btn btn-primary', onclick: () => validatePresence(store, channel) }, 'Reintentar')), steps('CU-06 · E-1')));

  const inside = (store) => h('div', { class: 'banner good' }, icon('check'), h('div', {}, h('strong', {}, `Estás en ${store.name}`), h('span', {}, simulate ? 'Presencia simulada' : `Dentro de la geocerca de ${GEOFENCE_M} m · la ubicación no se guardó`)));

  // ---------- Paso 5 (voz o texto) y pasos 6–7 ----------
  const captureVoice = (store, prevText = '') => {
    const ta = h('textarea', { class: 'input', rows: 5, maxlength: 2000, value: prevText, placeholder: 'Ej.: «Leche La Serenísima 1 litro a 1890, 2x1. No hay aceite Natura. Jueves 25 % con Mercado Pago, tope 5000. La balanza no funciona.»' });
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null;
    const micBtn = SR
      ? h('button', { class: 'btn btn-secondary', type: 'button', 'data-tip': 'Dictado con el servicio de voz del dispositivo', onclick: () => {
          if (rec) return rec.stop();
          rec = new SR();
          rec.lang = 'es-AR';
          rec.interimResults = true;
          rec.continuous = true;
          const base = ta.value ? `${ta.value} ` : '';
          rec.onresult = (e) => (ta.value = base + [...e.results].map((r) => r[0].transcript).join(' '));
          rec.onend = () => ((rec = null), micBtn.classList.remove('rec'));
          rec.onerror = (e) => toast(e.error === 'not-allowed' ? 'Permiso de micrófono denegado' : 'No se pudo dictar', 'error');
          micBtn.classList.add('rec');
          rec.start();
        } }, icon('mic'), 'Dictar')
      : null;
    show(
      card(
        inside(store),
        field('5. Dictá o escribí el aporte', ta, 'Podés incluir varios productos, promociones de bancos o billeteras (días, porcentaje, tope y vigencia) y problemas de la sucursal; separalos con punto o en renglones distintos.'),
        h('div', { class: 'row end' }, micBtn, h('button', { class: 'btn btn-primary', onclick: () => {
          if (ta.value.trim().length < 4) return toast('Dictá o escribí el aporte', 'info');
          interpretContent(store, 'voz', ta.value, () => captureVoice(store, ta.value)); // pasos 6–7
        } }, icon('sparkle', { size: 18 }), 'Enviar')),
        steps('CU-06 · paso 5')
      )
    );
    setTimeout(() => ta.focus(), 50);
  };

  // ---------- Paso 5 (foto de cartel) y pasos 6–7 ----------
  const captureCartel = async (store) => {
    const hasOcr = await OCR.ocrAvailable();
    const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'visually-hidden', id: 'cartel-file' });
    const ta = h('textarea', { class: 'input', rows: 4, maxlength: 2000, placeholder: 'Copiá el texto del cartel. Ej.: «Jueves 25 % de descuento con Cuenta DNI, tope $ 5.000 por semana, válido hasta el 31/12»' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      if (f.size > 15 * 1024 * 1024) return toast('La imagen es demasiado grande', 'error');
      const prog = h('div', { class: 'progress' }, h('div', { class: 'progress-bar' }));
      show(card(inside(store), h('p', {}, 'Leyendo el cartel…'), prog, steps('CU-06 · pasos 6–7')));
      let text = '';
      try {
        text = await OCR.recognize(f, (p) => (prog.firstChild.style.width = `${Math.round(p * 100)}%`)); // la imagen no se guarda
      } catch {
        text = '';
      }
      interpretContent(store, 'cartel', text, () => captureCartel(store));
    });
    show(
      card(
        inside(store),
        h('h2', { class: 'h3' }, '5. Fotografiá el cartel'),
        hasOcr
          ? h('label', { for: 'cartel-file', class: 'drop' }, icon('camera', { size: 36 }), h('strong', {}, 'Fotografiar el cartel o elegir una imagen'), h('small', {}, 'Precios, promociones del comercio o de bancos y billeteras. La imagen no se guarda.'))
          : h('div', { class: 'stack' }, h('p', { class: 'notice' }, icon('info'), 'El lector de carteles (OCR) no está instalado en esta versión: escribí el texto del cartel y se interpreta igual.'), field('Texto del cartel', ta), h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', onclick: () => (ta.value.trim().length < 4 ? toast('Escribí el texto del cartel', 'info') : interpretContent(store, 'cartel', ta.value, () => captureCartel(store))) }, icon('sparkle', { size: 18 }), 'Enviar'))),
        file,
        steps('CU-06 · paso 5')
      )
    );
  };

  // Pasos 6–7: el Servicio Cloud IA devuelve los datos extraídos con su confianza · E-2 si no hay datos reconocibles
  const interpretContent = (store, channel, text, retry) => {
    const ext = extractAporte(text);
    if (!ext.items.length && !ext.payPromos.length && !ext.problems.length) {
      return show(card(h('div', { class: 'banner bad' }, icon('alert'), h('div', {}, h('strong', {}, channel === 'cartel' ? 'El cartel es ilegible o no tiene datos reconocibles' : 'No se reconocieron datos en el aporte'), h('span', {}, channel === 'cartel' ? 'Repetí la foto con buena luz, de frente y sin reflejos.' : 'Repetí el aporte nombrando el producto y la marca, y el precio, el stock o la promoción.'))), h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', onclick: retry }, 'Repetir la captura')), steps('CU-06 · E-2')));
    }
    buildDraft(store, channel, ext);
  };

  // Paso 8: empareja con el catálogo, contrasta con lo publicado y arma el borrador
  const buildDraft = async (store, channel, ext) => {
    const memberships = new Set(UD.get('profile').memberships || []);
    const promos = Cat.promosForStore(store.id);
    const day = new Date().getDay();
    const items = [];
    for (const it of ext.items) items.push(await contrastItem(store, { ...it, matchedBy: 'similitud de la descripción' }, promos, day, memberships));
    const draft = {
      channel,
      store,
      items,
      payPromos: ext.payPromos.map((p) => ({ ...p, until: p.until || null })),
      problems: [...ext.problems],
      until: ext.until || null,
      days: ext.days || null,
      lowConfidence: ext.items.some((i) => i.confidence < 0.6),
    };
    reviewDraft(draft);
  };

  const contrastItem = async (store, it, promos = Cat.promosForStore(store.id), day = new Date().getDay(), memberships = new Set(UD.get('profile').memberships || [])) => {
    if (!it.product) return { ...it, published: null };
    const cur = await Cat.currentPrice(store.id, it.product.id);
    const published = volumeCost(1, 9, it.product, promos, day, { memberships }).label || null;
    return { ...it, published: { price: cur?.price ?? null, promo: published } };
  };

  // ---------- Paso 9: el Colaborador revisa el borrador, corrige o completa y confirma ----------
  const reviewDraft = (draft, errors = []) => {
    const itemsEl = h('ul', { class: 'draft-items' });
    const drawItems = () => {
      clear(itemsEl);
      draft.items.forEach((it, idx) => {
        const prodBtn = h('button', { type: 'button', class: ['btn', 'btn-sm', it.product ? 'btn-ghost' : 'btn-warn'], onclick: async () => {
          const r = await pickProduct({ allowGeneric: false, title: '¿Qué producto es?' });
          if (!r) return;
          draft.items[idx] = await contrastItem(draft.store, { ...it, product: Cat.product(r.productId), matchedBy: 'elegido por el Colaborador', confidence: 1 });
          drawItems();
        } }, it.product ? `✓ ${it.product.name}` : 'Elegir producto');
        const price = h('input', { type: 'number', class: 'input', min: 1, step: 1, inputmode: 'numeric', value: it.price ?? '', 'aria-label': 'Precio en góndola', onchange: (e) => (it.price = Number(e.target.value) || null) });
        const stock = h('select', { class: 'input', 'aria-label': 'Stock', onchange: (e) => (it.stock = e.target.value || null) }, h('option', { value: '' }, 'Stock sin informar'), h('option', { value: 'ok', selected: it.stock === 'ok' }, 'Hay stock'), h('option', { value: 'out', selected: it.stock === 'out' }, 'Sin stock'));
        const promo = h('select', { class: 'input', 'aria-label': 'Promoción del comercio', onchange: (e) => (it.promo = parsePromoOption(e.target.value)) }, h('option', { value: '' }, 'Sin promoción'), PROMO_OPTIONS.map((p) => h('option', { value: p, selected: promoOptionOf(it.promo) === p }, p)));
        itemsEl.append(
          h(
            'li',
            { class: 'draft-item' },
            h('div', { class: 'row space' }, prodBtn, h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Quitar del aporte', onclick: () => (draft.items.splice(idx, 1), drawItems()) }, icon('trash', { size: 16 }))),
            it.confidence != null && it.confidence < 0.6 && it.matchedBy !== 'elegido por el Colaborador' ? h('p', { class: 'small warn-text' }, `Confianza baja (${Math.round(it.confidence * 100)} %): confirmá el producto.${it.alternatives?.length ? ' ¿Quisiste decir…? ' : ''}`, (it.alternatives || []).slice(0, 3).map((p) => h('button', { type: 'button', class: 'link', onclick: async () => ((draft.items[idx] = await contrastItem(draft.store, { ...it, product: p, matchedBy: 'elegido por el Colaborador', confidence: 1 })), drawItems()) }, p.name, ' '))) : null,
            h('div', { class: 'grid3' }, field('Precio ($)', price), field('Stock', stock), field('Promoción', promo)),
            it.published ? h('p', { class: 'small muted' }, `Publicado: ${it.published.price != null ? money(it.published.price) : 'sin precio'}${it.published.promo ? ` · ${it.published.promo}` : ' · sin promoción'}${it.matchedBy ? ` · emparejado por ${it.matchedBy}` : ''}`) : null
          )
        );
      });
      if (!draft.items.length) itemsEl.append(h('li', { class: 'muted small' }, 'Sin productos.'));
    };
    const payEl = h('ul', { class: 'draft-items' });
    const drawPay = () => {
      clear(payEl);
      draft.payPromos.forEach((pp, idx) => {
        const issuer = h('select', { class: 'input', 'aria-label': 'Emisor', onchange: (e) => (pp.issuer = e.target.value) }, h('option', { value: '' }, 'Emisor…'), Object.keys(PAYMENT_ISSUERS).map((k) => h('option', { value: k, selected: pp.issuer === k }, k)));
        const pct = h('input', { type: 'number', class: 'input', min: 1, max: 90, value: pp.pct ?? '', 'aria-label': 'Porcentaje', onchange: (e) => (pp.pct = Number(e.target.value) || null) });
        const cap = h('input', { type: 'number', class: 'input', min: 1, value: pp.cap ?? '', placeholder: 'sin tope', 'aria-label': 'Tope', onchange: (e) => (pp.cap = Number(e.target.value) || null) });
        const period = h('select', { class: 'input', 'aria-label': 'Período del tope', onchange: (e) => (pp.capPeriod = e.target.value) }, Object.entries(PR.CAP_PERIODS).map(([k, l]) => h('option', { value: k, selected: pp.capPeriod === k }, l)));
        const until = h('input', { type: 'date', class: 'input', value: pp.until || '', 'aria-label': 'Vigente hasta', onchange: (e) => (pp.until = e.target.value || null) });
        const daysBox = h('div', { class: 'chips' });
        const drawDays = () => {
          clear(daysBox);
          [1, 2, 3, 4, 5, 6, 0].forEach((d) => daysBox.append(chip(PR.DAYS_SHORT[d], { title: DAYS[d], active: (pp.days || []).includes(d), onClick: () => ((pp.days = (pp.days || []).includes(d) ? pp.days.filter((x) => x !== d) : [...(pp.days || []), d]), pp.days.length || (pp.days = null), drawDays()) })));
        };
        drawDays();
        payEl.append(h('li', { class: 'draft-item' }, h('div', { class: 'row space' }, h('strong', {}, 'Promoción de medio de pago'), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Quitar', onclick: () => (draft.payPromos.splice(idx, 1), drawPay()) }, icon('trash', { size: 16 }))), h('div', { class: 'grid3' }, field('Emisor', issuer), field('% de descuento', pct), field('Tope ($)', cap)), h('div', { class: 'grid2' }, field('Período del tope', period), field('Vigente hasta', until, 'Vacío = 7 días desde hoy')), field('Días', daysBox, 'Vacío = todos los días')));
      });
    };
    const probEl = h('ul', { class: 'draft-items' });
    const drawProblems = () => {
      clear(probEl);
      draft.problems.forEach((p, idx) => probEl.append(h('li', { class: 'row' }, h('input', { class: 'input', value: p, maxlength: 160, 'aria-label': 'Problema de la sucursal', onchange: (e) => (draft.problems[idx] = e.target.value) }), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Quitar', onclick: () => (draft.problems.splice(idx, 1), drawProblems()) }, icon('trash', { size: 16 })))));
    };
    drawItems();
    drawPay();
    drawProblems();
    const untilAll = h('input', { type: 'date', class: 'input', value: draft.until || '', onchange: (e) => (draft.until = e.target.value || null) });
    show(
      card(
        h('h2', { class: 'h3' }, '9. Revisá el borrador del aporte'),
        h('p', { class: 'muted small' }, `${draft.store.name} · ${draft.channel === 'cartel' ? 'foto de cartel' : 'voz o texto'}`),
        errors.length ? h('div', { class: 'banner bad', role: 'alert' }, icon('alert'), h('div', {}, h('strong', {}, 'El aporte no es válido'), h('ul', { class: 'bullets' }, errors.map((e) => h('li', {}, e))))) : null,
        errors.length ? steps('CU-06 · E-3') : null,
        h('h3', { class: 'h4' }, 'Productos'),
        itemsEl,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => (draft.items.push({ product: null, price: null, stock: null, promo: null, confidence: 1, matchedBy: 'elegido por el Colaborador' }), drawItems()) }, icon('plus', { size: 16 }), 'Agregar producto'),
        field('Vigencia de las promociones del comercio', untilAll, 'Si el cartel no la informa, vale 7 días desde hoy.'),
        h('h3', { class: 'h4' }, 'Promociones de bancos y billeteras'),
        payEl,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => (draft.payPromos.push({ issuer: '', pct: null, cap: null, capPeriod: 'compra', days: null, until: null, mode: 'caja' }), drawPay()) }, icon('plus', { size: 16 }), 'Agregar promoción de medio de pago'),
        h('h3', { class: 'h4' }, 'Problemas de la sucursal'),
        probEl,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => (draft.problems.push(''), drawProblems()) }, icon('plus', { size: 16 }), 'Agregar problema'),
        h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => (draft.channel === 'cartel' ? captureCartel(draft.store) : captureVoice(draft.store)) }, 'Volver a capturar'), h('button', { class: 'btn btn-primary btn-lg', onclick: (e) => validateDraft(draft, e.currentTarget) }, icon('check'), 'Confirmar')),
        steps('CU-06 · paso 9')
      )
    );
  };

  // ---------- Paso 10: validación · A-3 (precio fuera de rango) · E-3 (no válido) ----------
  const validateDraft = async (draft, btn) => {
    draft.problems = draft.problems.map((p) => p.trim()).filter(Boolean);
    const errors = [];
    draft.items.forEach((it, i) => {
      if (!it.product) errors.push(`Producto ${i + 1}: elegí a qué producto del catálogo corresponde`);
      else if (it.price == null && !it.stock && !it.promo) errors.push(`${it.product.name}: indicá el precio, el stock o la promoción`);
    });
    if (draft.until && draft.until < dayKey()) errors.push('La vigencia de las promociones ya venció');
    draft.payPromos.forEach((pp, i) => {
      if (!pp.issuer) errors.push(`Promoción de medio de pago ${i + 1}: falta el emisor`);
      if (!(pp.pct >= 1 && pp.pct <= 90)) errors.push(`Promoción de medio de pago ${i + 1}: el porcentaje debe estar entre 1 y 90`);
      if (pp.until && pp.until < dayKey()) errors.push(`Promoción de medio de pago ${i + 1}: ya venció`);
    });
    if (!draft.items.length && !draft.payPromos.length && !draft.problems.length) errors.push('El aporte quedó vacío');
    if (errors.length) return reviewDraft(draft, errors); // E-3: vuelve al paso 9
    setBusy(btn, true, 'Validando…');
    let flagged = false;
    for (const it of draft.items) {
      if (!it.price) continue;
      const ref = await referencePrice(draft.store.id, it.product);
      if (outOfRange(it.price, ref)) {
        // A-3: aviso de posible error; confirmar (sin puntos) o corregir (vuelve al paso 9)
        const ok = await confirmDialog('Precio fuera del rango habitual', `${it.product.name}: ${money(it.price)} está fuera del rango plausible (entre ${money(ref * RANGE_MIN)} y ${money(ref * RANGE_MAX)}). Si lo confirmás, el aporte se registra sin puntos.`, { ok: 'Confirmar el precio', cancel: 'Corregir' });
        if (!ok) return reviewDraft(draft);
        flagged = true;
      }
    }
    await registerDraft(draft, flagged);
  };

  // ---------- Paso 11: registrar el aporte, recalcular la reputación y acreditar puntos ----------
  const registerDraft = async (draft, flagged) => {
    const store = draft.store;
    const ref = Cat.newAporteRef();
    const rec = { prices: [], promoIds: [], stock: [], incidentIds: [] };
    const notes = [];
    const source = simulate ? 'gondola-sim' : 'gondola';
    const until = draft.until || plusDays(DEFAULT_VALIDITY_DAYS);
    const promos = Cat.promosForStore(store.id);
    const day = new Date().getDay();
    const memberships = new Set(UD.get('profile').memberships || []);
    for (const it of draft.items) {
      if (it.price) {
        const { prev } = await Cat.recordPrice({ storeId: store.id, productId: it.product.id, price: Math.round(it.price), source, aporteRef: ref });
        rec.prices.push({ storeId: store.id, productId: it.product.id, price: Math.round(it.price), prev: prev || null });
      }
      if (it.stock) {
        const prevStock = await Cat.stockRecord(store.id, it.product.id);
        await Cat.setStock(store.id, it.product.id, it.stock === 'out', ref);
        rec.stock.push({ storeId: store.id, productId: it.product.id, out: it.stock === 'out', prev: prevStock || null });
      }
      const published = volumeCost(1, 9, it.product, promos, day, { memberships }).label;
      if (it.promo && it.stock !== 'out') {
        const id = `ap-${store.id}-${it.product.id}`; // reemplaza la anterior aportada para ese producto y sucursal
        await Cat.addPromo({ id, storeId: store.id, chainId: null, productId: it.product.id, days: draft.days, from: dayKey(), until, membership: null, condition: null, maxUnits: null, source, author: session.account.displayName, authorId: session.reporterId, createdAt: Date.now(), aporteRef: ref, ...mechFields(it.promo) });
        rec.promoIds.push(id);
      }
      // incidencias: precio o promoción distintos de lo publicado, y faltante de un producto en oferta
      const cur = it.published?.price;
      if ((cur && it.price && Math.abs(it.price - cur) / cur > 0.03) || (it.promo && !published) || (!it.promo && published && it.stock === 'ok')) {
        const x = await Cat.addIncident({ storeId: store.id, productId: it.product.id, type: 'condicion', reporter: session.reporterId });
        if (x.id) rec.incidentIds.push(x.id);
        notes.push(`Incidencia «condición no informada» en ${it.product.name}${x.confirmed ? ' · confirmada por otro usuario' : ''}`);
      }
      if (it.stock === 'out' && published) {
        const x = await Cat.addIncident({ storeId: store.id, productId: it.product.id, type: 'faltante', reporter: session.reporterId });
        if (x.id) rec.incidentIds.push(x.id);
        notes.push(`Incidencia «faltante de producto en oferta» en ${it.product.name}${x.confirmed ? ' · confirmada por otro usuario' : ' · se confirma si otro usuario la corrobora en 48 h'}`);
      }
    }
    for (const [i, pp] of draft.payPromos.entries()) {
      const id = `ap-pay-${store.chainId}-${pp.issuer.replace(/\W+/g, '').toLowerCase()}-${Date.now().toString(36)}${i}`;
      await Cat.addPromo({ id, type: 'payment', chainId: store.chainId, storeId: null, issuer: pp.issuer, kind: null, network: null, pct: pp.pct, cap: pp.cap || null, capPeriod: pp.capPeriod || 'compra', minPurchase: null, mode: pp.mode || 'caja', days: pp.days && pp.days.length ? [...pp.days].sort() : null, from: dayKey(), until: pp.until || plusDays(DEFAULT_VALIDITY_DAYS), membership: null, condition: null, source, author: session.account.displayName, authorId: session.reporterId, createdAt: Date.now(), aporteRef: ref });
      rec.promoIds.push(id);
    }
    for (const p of draft.problems) {
      const x = await Cat.addIncident({ storeId: store.id, productId: null, type: 'otro', reporter: session.reporterId, text: p });
      if (x.id) rec.incidentIds.push(x.id);
      notes.push(`Problema registrado: «${p}»`);
    }
    // puntos con topes antifraude (reglas públicas)
    const act = UD.get('activity');
    const today = new Date().toDateString();
    const todays = act.reports.filter((x) => new Date(x.ts).toDateString() === today && x.points > 0).length;
    const recentSame = draft.items.length && draft.items.every((it) => act.reports.some((x) => x.storeId === store.id && x.productIds?.includes(it.product.id) && Date.now() - x.ts < POINT_RULES.mismaSucursalProductoHoras * 3600000));
    let points = 0;
    let why = '';
    if (simulate) why = 'Presencia simulada: sin puntos.';
    else if (flagged) why = 'Precio fuera del rango habitual confirmado: el aporte se registró sin puntos.';
    else if (todays >= POINT_RULES.topeReportesDia) why = 'Alcanzaste el tope diario de aportes con puntos.';
    else if (recentSame) why = 'Ya aportaste estos productos aquí hace poco: sin puntos.';
    else points = POINT_RULES.reporte * Math.max(1, Math.min(3, draft.items.length + draft.payPromos.length)) + (notes.length ? POINT_RULES.reporteConIncidencia : 0);
    const summary = [draft.items.map((it) => `${it.product.name}${it.price ? ` ${money(it.price)}` : ''}${it.stock === 'out' ? ' sin stock' : ''}${it.promo ? ` · ${it.promo.label}` : ''}`).join('; '), draft.payPromos.map((pp) => `${pp.pct} % ${pp.issuer}`).join('; '), draft.problems.join('; ')].filter(Boolean).join(' · ');
    const aporte = await Cat.registerAporte({ ref, accountId: session.account.id, pseudoId: session.account.pseudoId, author: session.account.displayName, channel: draft.channel, what: draft.channel === 'cartel' ? 'Foto de cartel' : 'Voz o texto', storeId: store.id, summary, ...rec, points, outOfRange: flagged });
    act.reports.unshift({ ts: Date.now(), aporteId: aporte.id, storeId: store.id, productIds: draft.items.map((it) => it.product.id), points });
    act.reports = act.reports.slice(0, 300);
    await UD.save('activity');
    const total = points ? await addPoints(points, `Aporte en ${store.name}`) : session.account.points;
    finish({ title: 'Aporte registrado', store, points, total, why, notes, extra: [rec.promoIds.length ? `Las promociones quedan vigentes ${draft.until ? `hasta el ${draft.until}` : `${DEFAULT_VALIDITY_DAYS} días`} y ya se aplican en las búsquedas.` : null] });
  };

  // ---------- Paso 12: aporte registrado, puntos y reputación ----------
  const finish = async ({ title, store, points, total, why, notes = [], extra = [] }) => {
    const rep = store ? await Cat.reputation(store.id) : null;
    show(
      card(
        h('div', { class: 'banner good' }, icon('check'), h('div', {}, h('strong', {}, title), h('span', {}, points ? `Sumaste ${points} puntos (total ${total}).` : why || 'Sin puntos.'))),
        notes.length ? h('ul', { class: 'bullets' }, notes.map((n) => h('li', {}, n))) : null,
        ...extra.filter(Boolean).map((x) => h('p', { class: 'muted small' }, x)),
        rep ? h('p', { class: 'muted small' }, `Reputación de ${store.name}: ${rep.score}/100 (${rep.incidents} incidencia(s) en 90 días).`) : null,
        h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', onclick: () => step1(store) }, 'Hacer otro aporte')),
        steps('CU-06 · paso 12')
      )
    );
  };

  // ---------- Canal «ticket de compra» (A-1): pasos 5 a 12 ----------
  const captureTicket = async (store) => {
    const hasOcr = await OCR.ocrAvailable();
    const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'visually-hidden', id: 'ticket-file' });
    const blank = () => ({ cuit: null, date: dayKey(), time: null, total: null, payment: null, items: [], storeHint: '' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      if (f.size > 15 * 1024 * 1024) return toast('La imagen es demasiado grande', 'error');
      const prog = h('div', { class: 'progress' }, h('div', { class: 'progress-bar' }));
      show(card(h('p', {}, 'Leyendo el ticket…'), prog, steps('CU-06 · pasos 6–7')));
      try {
        const text = await OCR.recognize(f, (p) => (prog.firstChild.style.width = `${Math.round(p * 100)}%`));
        const t = OCR.parseTicket(text);
        if (text.replace(/\s/g, '').length < 30 || (!t.items.length && !t.total)) throw new Error('ilegible');
        ticketReview(store, t);
      } catch (e) {
        show(card(h('div', { class: 'banner bad' }, icon('alert'), h('div', {}, h('strong', {}, 'El ticket es ilegible'), h('span', {}, e.message === 'ilegible' ? 'Repetí la foto con buena luz y sin pliegues.' : e.message))), h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary', onclick: () => captureTicket(store) }, 'Repetir la captura')), steps('CU-06 · E-2')));
      }
    });
    show(
      card(
        h('p', { class: 'muted small' }, `${store.name} · ticket de compra (no requiere estar en la sucursal)`),
        h('h2', { class: 'h3' }, '5. Fotografiá el ticket'),
        hasOcr ? h('label', { for: 'ticket-file', class: 'drop' }, icon('camera', { size: 36 }), h('strong', {}, 'Fotografiar el ticket o elegir una imagen'), h('small', {}, 'La imagen se procesa en el dispositivo y no se guarda.')) : h('p', { class: 'notice' }, icon('info'), 'El lector de tickets (OCR) no está instalado en esta versión: completá los datos del ticket en el borrador.'),
        file,
        h('div', { class: 'row end' }, h('button', { class: 'btn btn-ghost', onclick: () => ticketReview(store, blank()) }, hasOcr ? 'Completar sin foto' : 'Completar los datos')),
        steps('CU-06 · A-1 · paso 5')
      )
    );
  };

  // Paso 8 (emparejamiento por código de barras o similitud) y paso 9 (revisión)
  const ticketReview = (store, t, errors = []) => {
    const cuit = h('input', { class: 'input mono', value: t.cuit || '', placeholder: '30-12345678-9', inputmode: 'numeric' });
    const date = h('input', { type: 'date', class: 'input', value: t.date || dayKey(), max: dayKey() });
    const time = h('input', { type: 'time', class: 'input', value: t.time || '' });
    const total = h('input', { type: 'number', class: 'input', min: 0, step: '0.01', value: t.total ?? '', inputmode: 'decimal' });
    const lines = t.lines || t.items.map((i) => {
      const m = matchLine(i.desc);
      return { ...i, product: m.product, matchedBy: m.by };
    });
    t.lines = lines;
    const linesEl = h('ul', { class: 'ticket-lines' });
    const sumEl = h('p', { class: 'muted small' });
    const payDisc = h('input', { type: 'number', class: 'input', min: 0, step: '0.01', inputmode: 'decimal', value: t.payDiscount || '', placeholder: '0', onchange: () => upd() });
    const upd = () => {
      const gross = lines.reduce((a, l) => a + (l.amount || 0), 0);
      const ld = lines.reduce((a, l) => a + (l.discount || 0), 0);
      sumEl.textContent = `Suma de ítems ${money(gross)} − descuentos por promociones ${money(ld)} − descuento del medio de pago ${money(Number(payDisc.value) || 0)} = ${money(gross - ld - (Number(payDisc.value) || 0))}`;
    };
    const drawLines = () => {
      clear(linesEl);
      lines.forEach((l, idx) => {
        const desc = h('input', { class: 'input', value: l.desc, 'aria-label': 'Descripción', onchange: (e) => {
          l.desc = e.target.value;
          if (!l.manual) {
            const m = matchLine(l.desc);
            l.product = m.product;
            l.matchedBy = m.by;
            drawLines();
          }
        } });
        const qty = h('input', { type: 'number', class: 'input qty', min: 1, step: 1, value: l.qty, 'aria-label': 'Cantidad', onchange: (e) => ((l.qty = Math.max(1, Math.trunc(+e.target.value || 1))), upd()) });
        const amt = h('input', { type: 'number', class: 'input', min: 0, step: '0.01', value: l.amount, 'aria-label': 'Importe de lista', 'data-tip': 'Importe de la línea sin descuentos', onchange: (e) => ((l.amount = +e.target.value || 0), upd()) });
        const promoSel = h('select', { class: 'input', 'aria-label': 'Promoción aplicada', onchange: (e) => ((l.promo = e.target.value || null), upd()) }, [h('option', { value: '' }, 'Sin promoción'), ...PROMO_OPTIONS.map((x) => h('option', { value: x, selected: l.promo === x }, x))]);
        const disc = h('input', { type: 'number', class: 'input', min: 0, step: '0.01', value: l.discount || '', placeholder: 'Desc. $', 'aria-label': 'Descuento de la línea', onchange: (e) => ((l.discount = Math.max(0, +e.target.value || 0)), upd()) });
        const prodBtn = h('button', { type: 'button', class: ['btn', 'btn-sm', l.product ? 'btn-ghost' : 'btn-warn'], onclick: async () => {
          const r = await pickProduct({ allowGeneric: false, title: 'Asociar con el catálogo' });
          if (r) {
            l.product = Cat.product(r.productId);
            l.manual = true;
            l.matchedBy = 'elegido por el Colaborador';
            drawLines();
          }
        } }, l.product ? `✓ ${l.product.name}` : 'Sin correspondencia: asociar');
        linesEl.append(h('li', {}, h('div', { class: 'grid-line' }, desc, qty, amt), h('div', { class: 'grid2' }, promoSel, disc), h('div', { class: 'row space' }, prodBtn, h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => (lines.splice(idx, 1), drawLines(), upd()) }, icon('trash', { size: 16 }), 'Descartar línea')), l.product && l.matchedBy && !l.manual ? h('small', { class: 'muted' }, `Emparejado por ${l.matchedBy}: revisalo.`) : null));
      });
    };
    const paySel = h('select', { class: 'input', 'data-tip': 'Con qué pagaste: sirve para los topes de reintegro y tus estadísticas' }, [h('option', { value: '' }, 'Sin indicar'), h('option', { value: 'Efectivo', selected: t.payment === 'Efectivo' }, 'Efectivo'), ...[...new Set([...UD.get('profile').payments.map((p) => p.issuer), ...Object.keys(PAYMENT_ISSUERS)])].filter((x) => x !== 'Efectivo').map((x) => h('option', { value: x, selected: t.payment === x }, x))]);
    drawLines();
    upd();
    const confirmBtn = h('button', { class: 'btn btn-primary btn-lg', onclick: () => {
      Object.assign(t, { cuit: cuit.value.trim() || null, date: date.value, time: time.value, total: Number(total.value), payment: paySel.value || null, payDiscount: Math.max(0, Number(payDisc.value) || 0) });
      ticketValidate(store, t, confirmBtn);
    } }, icon('check'), 'Confirmar');
    show(
      card(
        h('h2', { class: 'h3' }, '9. Revisá el borrador del ticket'),
        h('p', { class: 'muted small' }, store.name),
        errors.length ? h('div', { class: 'banner bad', role: 'alert' }, icon('alert'), h('div', {}, h('strong', {}, 'Ticket rechazado (no se otorgan puntos)'), h('ul', { class: 'bullets' }, errors.map((e) => h('li', {}, e))))) : null,
        errors.length ? steps('CU-06 · E-3') : null,
        h('div', { class: 'grid2' }, field('CUIT del comercio', cuit), field('Total ($)', total)),
        h('div', { class: 'grid2' }, field('Fecha', date), field('Hora', time)),
        h('div', { class: 'grid2' }, field('Medio de pago', paySel), field('Descuento o reintegro del medio de pago ($)', payDisc, null, 'El descuento bancario o de billetera que figura en el ticket (0 si no hubo).')),
        h('h3', { class: 'h4' }, 'Ítems'),
        linesEl,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => (lines.push({ desc: '', qty: 1, amount: 0, product: null, promo: null, discount: 0 }), drawLines(), upd()) }, icon('plus', { size: 16 }), 'Agregar ítem'),
        sumEl,
        h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => captureTicket(store) }, 'Volver a capturar'), confirmBtn),
        steps('CU-06 · pasos 8–9')
      )
    );
  };

  // Paso 10 del ticket: CUIT, coherencia, antigüedad, duplicado y rango de precios
  const ticketValidate = async (store, t, btn) => {
    const lines = t.lines;
    const errors = [];
    if (!lines.length) errors.push('El ticket no tiene ítems');
    const unmatched = lines.filter((l) => !l.product).length;
    if (unmatched) errors.push(`Hay ${unmatched} línea(s) sin producto: asocialas o descartalas`);
    setBusy(btn, true, 'Validando…');
    const data = { storeId: store.id, cuit: t.cuit, date: t.date, time: t.time, total: t.total, items: lines, payment: t.payment, payDiscount: t.payDiscount };
    const a = await OCR.audit(data, Cat.hasTicket);
    if (!a.ok) errors.push(...a.issues);
    if (errors.length) return ticketReview(store, t, errors); // E-3: vuelve al paso 9
    let flagged = false;
    for (const l of lines) {
      const unit = Math.round(l.amount / l.qty);
      const ref = await referencePrice(store.id, l.product);
      if (outOfRange(unit, ref)) {
        const ok = await confirmDialog('Precio fuera del rango habitual', `${l.product.name}: ${money(unit)} por unidad está fuera del rango plausible (${money(ref * RANGE_MIN)} a ${money(ref * RANGE_MAX)}). Si lo confirmás, el ticket se registra sin puntos.`, { ok: 'Confirmar el precio', cancel: 'Corregir' });
        if (!ok) return ticketReview(store, t);
        flagged = true;
      }
    }
    await ticketRegister(store, data, a, flagged);
  };

  // Paso 11 del ticket: precios verificados, promociones por línea, historial personal y puntos
  const ticketRegister = async (store, data, a, flagged) => {
    const ref = Cat.newAporteRef();
    const rec = { prices: [], promoIds: [] };
    await Cat.addTicket(a.fingerprint); // el ticket no puede volver a cargarse
    for (const l of data.items) {
      const unit = Math.round(l.amount / l.qty);
      const { prev } = await Cat.recordPrice({ storeId: data.storeId, productId: l.product.id, price: unit, source: 'ticket', verified: true, date: data.date, aporteRef: ref });
      rec.prices.push({ storeId: data.storeId, productId: l.product.id, price: unit, prev: prev || null });
    }
    // promociones aplicadas por línea: para ese día de la semana, 7 días desde el aporte
    const wd = new Date(`${data.date}T12:00`).getDay();
    for (const l of data.items.filter((x) => x.promo)) {
      const p = parsePromoOption(l.promo);
      const id = `tk-${data.storeId}-${l.product.id}`;
      await Cat.addPromo({ id, storeId: data.storeId, chainId: null, productId: l.product.id, days: [wd], from: data.date, until: plusDays(DEFAULT_VALIDITY_DAYS), membership: null, condition: null, maxUnits: null, source: 'ticket', author: session.account.displayName, authorId: session.reporterId, createdAt: Date.now(), aporteRef: ref, ...mechFields(p) });
      rec.promoIds.push(id);
    }
    const act = UD.get('activity');
    const todays = act.tickets.filter((x) => new Date(x.ts).toDateString() === new Date().toDateString()).length;
    const pts = flagged ? 0 : todays < POINT_RULES.topeTicketsDia ? Math.min(POINT_RULES.ticketMaximo, data.items.length * POINT_RULES.ticketPorLinea) : 0;
    const aporte = await Cat.registerAporte({ ref, accountId: session.account.id, pseudoId: session.account.pseudoId, author: session.account.displayName, channel: 'ticket', what: 'Ticket de compra', storeId: store.id, summary: `${data.items.length} línea(s) · total ${money(data.total)}${data.payment ? ` · ${data.payment}` : ''}`, ...rec, points: pts, outOfRange: flagged });
    // historial personal cifrado: topes de reintegro (CU-03) y estadísticas (CU-08)
    act.tickets.unshift({ ts: Date.now(), aporteId: aporte.id, storeId: data.storeId, date: data.date, total: data.total, lines: data.items.length, points: pts, payment: data.payment, payDiscount: data.payDiscount, items: data.items.map((l) => ({ productId: l.product.id, qty: l.qty, amount: l.amount, promo: l.promo || null, discount: l.discount || 0 })) });
    act.tickets = act.tickets.slice(0, 200);
    await UD.save('activity');
    const total = pts ? await addPoints(pts, `Ticket de ${store.name}`) : session.account.points;
    finish({ title: 'Ticket registrado', store, points: pts, total, why: flagged ? 'Precio fuera del rango habitual confirmado: sin puntos.' : 'Alcanzaste el tope diario de tickets con puntos.', extra: [`${data.items.length} precio(s) verificados por compra real. La compra quedó en tu historial personal.`] });
  };

  // ---------- Canal «carga manual» (A-2) ----------
  const manualChoose = (store) => {
    if (collabLevel() < 2) return toast('La carga manual requiere Colaborador nivel 2', 'error');
    show(
      card(
        h('h2', { class: 'h3' }, 'A-2.1 ¿Qué querés cargar?'),
        h('div', { class: 'channel-grid' }, MANUAL_WHAT.map(([v, l, ic]) => h('button', { type: 'button', class: 'channel', onclick: () => manualForm(store, v) }, icon(ic, { size: 22 }), h('span', {}, l)))),
        h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => step1(store, 'manual') }, 'Volver')),
        steps('CU-06 · A-2.1')
      )
    );
  };

  const manualForm = (store, what, preset = null) => {
    const onDraft = (d) => manualReview(store, what, d); // A-2.2
    const titles = Object.fromEntries(MANUAL_WHAT.map(([v, l]) => [v, l]));
    const form =
      what === 'cadena' ? chainForm(onDraft)
      : what === 'sucursal' ? storeForm(onDraft)
      : what === 'producto' ? productForm(onDraft)
      : what === 'precio' ? priceForm(onDraft, store)
      : promoForm({ preset: preset || { type: what === 'promo-payment' ? 'payment' : 'pct', fixedClass: true, ...(store ? (what === 'promo-payment' ? { chainId: store.chainId } : { storeId: store.id }) : {}) }, onDraft });
    show(card(h('h2', { class: 'h3' }, `A-2.1 ${titles[what]}`), form, h('div', { class: 'row' }, h('button', { class: 'btn btn-ghost', onclick: () => manualChoose(store) }, 'Elegir otra cosa')), steps('CU-06 · A-2.1')));
  };

  const draftText = (d) =>
    d.what === 'cadena' ? `Cadena «${d.chain.name}»`
    : d.what === 'sucursal' ? `Sucursal «${d.store.name}» — ${d.addrText} (${d.store.lat.toFixed(5)}, ${d.store.lng.toFixed(5)})`
    : d.what === 'producto' ? `${d.product.name} · ${d.product.category} · código ${d.product.id}`
    : d.what === 'precio' ? `${Cat.product(d.productId).name}: ${money(d.price)} en ${Cat.store(d.storeId).name} (${d.date})`
    : PR.label(d.promo, Cat);

  // A-2.2 borrador con la vista previa del texto que verán los usuarios → paso 9
  const manualReview = (store, what, d, errors = []) =>
    show(
      card(
        h('h2', { class: 'h3' }, '9. Revisá el borrador'),
        errors.length ? h('div', { class: 'banner bad', role: 'alert' }, icon('alert'), h('div', {}, h('strong', {}, 'El aporte no es válido'), h('ul', { class: 'bullets' }, errors.map((e) => h('li', {}, e))))) : null,
        errors.length ? steps('CU-06 · E-3') : null,
        h('p', { class: 'promo-preview' }, `Así lo verán los usuarios: ${draftText(d)}`),
        h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => manualForm(store, what, d.what === 'promo' ? d.promo : null) }, 'Corregir'), h('button', { class: 'btn btn-primary btn-lg', onclick: (e) => manualValidate(store, what, d, e.currentTarget) }, icon('check'), 'Confirmar')),
        steps('CU-06 · A-2.2 · paso 9')
      )
    );

  // Paso 10 de la carga manual
  const manualValidate = async (store, what, d, btn) => {
    const errors = [];
    if (d.what === 'cadena' && Cat.chains().some((c) => c.name.toLowerCase() === d.chain.name.toLowerCase())) errors.push('Esa cadena ya existe');
    if (d.what === 'sucursal' && Cat.stores().some((s) => s.chainId === d.store.chainId && Geo.distanceKm(d.store, s) < 0.05)) errors.push('Ya existe una sucursal de la cadena a menos de 50 m');
    if (d.what === 'producto' && Cat.product(d.product.id)) errors.push('Ese código de barras ya existe');
    if (d.what === 'promo') {
      const e = validatePromo(d.promo);
      if (e) errors.push(e);
    }
    if (errors.length) return manualReview(store, what, d, errors); // E-3: vuelve al paso 9
    let flagged = false;
    if (d.what === 'precio') {
      const ref = await referencePrice(d.storeId, Cat.product(d.productId));
      if (outOfRange(d.price, ref)) {
        setBusy(btn, true);
        const ok = await confirmDialog('Precio fuera del rango habitual', `${money(d.price)} está fuera del rango plausible (${money(ref * RANGE_MIN)} a ${money(ref * RANGE_MAX)}). Si lo confirmás, se registra sin puntos.`, { ok: 'Confirmar el precio', cancel: 'Corregir' });
        if (!ok) return manualReview(store, what, d);
        flagged = true;
      }
    }
    await manualRegister(store, d, flagged);
  };

  // Paso 11 de la carga manual
  const manualRegister = async (store, d, flagged) => {
    const ref = Cat.newAporteRef();
    const rec = { prices: [], promoIds: [], created: {} };
    let st = store;
    if (d.what === 'cadena') {
      await Cat.addChains([d.chain]);
      rec.created.chainId = d.chain.id;
    } else if (d.what === 'sucursal') {
      await Cat.addStores([d.store]);
      rec.created.storeId = d.store.id;
      st = d.store;
    } else if (d.what === 'producto') {
      await Cat.addProducts([d.product]);
      rec.created.productId = d.product.id;
    } else if (d.what === 'precio') {
      const { prev } = await Cat.recordPrice({ storeId: d.storeId, productId: d.productId, price: d.price, source: 'manual', date: d.date, aporteRef: ref });
      rec.prices.push({ storeId: d.storeId, productId: d.productId, price: d.price, prev: prev || null });
      st = Cat.store(d.storeId);
    } else {
      const p = { ...d.promo, source: 'manual', author: session.account.displayName, authorId: session.reporterId, createdAt: Date.now(), aporteRef: ref };
      await Cat.addPromo(p);
      rec.promoIds.push(p.id);
      st = p.storeId ? Cat.store(p.storeId) : st;
    }
    const act = UD.get('activity');
    const today = new Date().toDateString();
    const todays = (act.manual || []).filter((x) => new Date(x.ts).toDateString() === today && x.points > 0).length;
    const pts = flagged || todays >= POINT_RULES.topeCargasDia ? 0 : POINT_RULES.cargaManual;
    const aporte = await Cat.registerAporte({ ref, accountId: session.account.id, pseudoId: session.account.pseudoId, author: session.account.displayName, channel: 'manual', what: `Carga manual: ${d.what === 'promo' ? 'promoción' : d.what}`, storeId: st?.id || null, summary: draftText(d), ...rec, points: pts, outOfRange: flagged });
    act.manual = [{ ts: Date.now(), aporteId: aporte.id, points: pts }, ...(act.manual || [])].slice(0, 300);
    await UD.save('activity');
    const total = pts ? await addPoints(pts, `Carga manual: ${d.what}`) : session.account.points;
    finish({ title: 'Carga registrada', store: st && d.what !== 'cadena' ? st : null, points: pts, total, why: flagged ? 'Precio fuera del rango habitual confirmado: sin puntos.' : 'Alcanzaste el tope diario de cargas con puntos.', extra: [`${draftText(d)}. Registrada con autor y fecha${d.what === 'precio' ? ' como nueva versión del histórico' : ''}.`] });
  };

  step1();
  return root;
}
