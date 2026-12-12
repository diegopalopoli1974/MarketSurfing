// CU-06 A-2: formularios de la carga manual del catálogo (Colaborador nivel 2 / Administrador).
// Cada formulario arma un BORRADOR (A-2.1/A-2.2) que se revisa, valida y registra en el flujo común de «Aportar datos».
import { h, icon, clear } from '../ui/dom.js';
import { toast, field } from '../ui/components.js';
import { pickProduct } from '../ui/picker.js';
import * as Cat from '../data/catalog.js';
import * as Geo from '../core/geo.js';
import { session } from '../app/session.js';
import { money } from '../core/engine.js';
import { dayKey } from '../data/demo-seed.js';

const UNITS = [
  ['g', 'gramos (g)'],
  ['kg', 'kilos (kg)'],
  ['ml', 'mililitros (ml)'],
  ['l', 'litros (L)'],
  ['u', 'unidades (u)'],
];

const slug = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function eanCheckDigit(d) {
  let sum = 0;
  const body = d.slice(0, -1);
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}
export function validEan(code) {
  const d = String(code || '').replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(d.length)) return false;
  return eanCheckDigit(d) === Number(d.at(-1));
}
function internalEan() {
  // prefijo 29 = código interno (no colisiona con productos reales)
  const body = '29' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0');
  const tmp = body + '0';
  return body + eanCheckDigit(tmp);
}

// ---------- Selector de sucursal ----------
export function storePicker(onPick, selected, onNew) {
  const q = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por cadena, barrio, localidad o dirección', 'data-tip': 'Escribí parte del nombre de la cadena, el barrio o la dirección' });
  const list = h('ul', { class: 'pick-list compact' });
  const chosen = h('p', { class: 'loc-chosen' }, selected ? `Elegido: ${selected.name}` : 'Ningún comercio elegido');
  const show = (stores) => {
    clear(list);
    for (const s of stores)
      list.append(h('li', {}, h('button', { type: 'button', class: 'pick-item', onclick: () => {
        chosen.textContent = `Elegido: ${s.name} — ${s.address}`;
        clear(list);
        q.value = '';
        onPick(s);
      } }, icon('store', { size: 18 }), h('span', {}, h('strong', {}, s.name), h('small', {}, `${s.address}${s.barrio ? ` · ${s.barrio}` : ''}${s.dist != null ? ` · ${Geo.fmtDistance(s.dist)}` : ''}`)))));
    if (!stores.length && q.value.trim()) list.append(h('li', { class: 'muted pad' }, 'No está en el catálogo: usá «Nuevo comercio».'));
  };
  q.addEventListener('input', () => {
    const n = norm(q.value.trim());
    show(n ? Cat.stores().filter((s) => norm(`${s.name} ${s.barrio} ${s.address}`).includes(n)).slice(0, 20) : []);
  });
  const near = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-tip': 'Lista las sucursales más cercanas a tu ubicación actual', onclick: async () => {
    try {
      const p = await Geo.gpsPosition();
      show(Cat.stores().map((s) => ({ ...s, dist: Geo.distanceKm(p, s) })).sort((a, b) => a.dist - b.dist).slice(0, 10));
    } catch (e) {
      toast(e.message, 'error');
    }
  } }, icon('gps', { size: 16 }), 'Más cercanos');
  const pick = (s) => {
    chosen.textContent = `Elegido: ${s.name} — ${s.address}`;
    clear(list);
    q.value = '';
    onPick(s);
  };
  const el = h('div', { class: 'stack' }, q, h('div', { class: 'row' }, near, onNew ? h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'data-tip': 'La sucursal no está en el catálogo: cargala con «Sucursal»', onclick: () => onNew(pick) }, icon('plus', { size: 16 }), 'Nuevo comercio') : null), list, chosen);
  return el;
}

// ---------- Precio ----------
export function priceForm(onDraft, presetStore = null) {
  const st = { store: presetStore, product: null };
  const prodBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-block', 'data-tip': 'Buscá el producto por nombre, marca o código de barras', onclick: async () => {
    const r = await pickProduct({ allowGeneric: false, title: 'Producto' });
    if (!r) return;
    st.product = Cat.product(r.productId);
    clear(prodBtn).append(icon('edit', { size: 18 }), st.product.name);
    refreshCurrent();
  } }, icon('search', { size: 18 }), 'Elegir producto');
  const current = h('p', { class: 'muted small' });
  const refreshCurrent = async () => {
    if (!st.store || !st.product) return (current.textContent = '');
    const c = await Cat.currentPrice(st.store.id, st.product.id);
    current.textContent = c ? `Precio vigente: ${money(c.price)} (${c.date}, fuente: ${c.source})` : 'Sin precio vigente en esta sucursal.';
  };
  const price = h('input', { type: 'number', class: 'input', min: 1, step: '0.01', inputmode: 'decimal' });
  const date = h('input', { type: 'date', class: 'input', value: dayKey(), max: dayKey() });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const next = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => {
    err.textContent = '';
    const v = Number(price.value);
    if (!st.store) return (err.textContent = 'Elegí la sucursal');
    if (!st.product) return (err.textContent = 'Elegí el producto; si no existe, cargalo antes con «Producto o marca»');
    if (!(v > 0 && v < 50_000_000)) return (err.textContent = 'Ingresá un precio válido');
    if (date.value > dayKey()) return (err.textContent = 'La fecha no puede ser futura');
    onDraft({ what: 'precio', storeId: st.store.id, productId: st.product.id, price: Math.round(v), date: date.value || dayKey() });
  } }, 'Ver borrador');
  return h(
    'div',
    { class: 'stack' },
    field('Sucursal', storePicker((s) => ((st.store = s), refreshCurrent()), st.store)),
    field('Producto', prodBtn, null, 'Si el producto o la marca no existen, cargalos primero con «Producto o marca».'),
    current,
    h('div', { class: 'grid2' }, field('Precio de lista ($)', price, null, 'El precio de góndola por unidad, sin descuentos.'), field('Fecha del precio', date, null, 'Cuándo viste o confirmaste el precio. No puede ser futura.')),
    err,
    h('div', { class: 'row end' }, next)
  );
}

// ---------- Cadena ----------
export function chainForm(onDraft) {
  const name = h('input', { class: 'input', maxlength: 40, placeholder: 'Ej.: Supermercado El Sol' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  return h(
    'div',
    { class: 'stack' },
    field('Nombre de la cadena o comercio independiente', name),
    err,
    h('div', { class: 'row end' }, h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => {
      const n = name.value.trim();
      if (n.length < 2) return (err.textContent = 'Escribí el nombre de la cadena');
      if (Cat.chains().some((c) => norm(c.name) === norm(n))) return (err.textContent = 'Esa cadena ya existe');
      onDraft({ what: 'cadena', chain: { id: `man-${slug(n)}-${Date.now().toString(36)}`, name: n, factor: 1, manual: true } });
    } }, 'Ver borrador'))
  );
}

// ---------- Sucursal ----------
export function storeForm(onDraft) {
  const chains = Cat.chains().sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const chainSel = h('select', { class: 'input' }, chains.map((c) => h('option', { value: c.id }, c.name)));
  const branch = h('input', { class: 'input', maxlength: 50, placeholder: 'Ej.: Caseros Centro' });
  const addr = h('input', { class: 'input', maxlength: 100, placeholder: 'Ej.: Bouchard 2855, Caseros', enterkeyhint: 'search' });
  const locOut = h('p', { class: 'loc-chosen' }, 'Sin ubicar todavía');
  const results = h('ul', { class: 'pick-list compact' });
  let point = null;
  const setPoint = (p, label) => {
    point = { lat: p.lat, lng: p.lng };
    locOut.textContent = `Ubicado: ${label} (${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`;
    clear(results);
  };
  const geocode = async () => {
    if (addr.value.trim().length < 5) return toast('Escribí la dirección: calle, altura y localidad', 'info');
    clear(results).append(h('li', { class: 'muted pad' }, 'Buscando…'));
    try {
      const r = await Geo.searchAddressOnline(addr.value);
      clear(results);
      for (const x of r) results.append(h('li', {}, h('button', { type: 'button', class: 'pick-item', onclick: () => setPoint(x, x.name) }, icon('pin', { size: 18 }), h('span', {}, x.name))));
    } catch (e) {
      clear(results).append(h('li', { class: 'form-error pad' }, `${e.message} También podés ubicarla con «Estoy en el local».`));
    }
  };
  addr.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), geocode()));
  const err = h('p', { class: 'form-error', role: 'alert' });
  const save = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => {
    err.textContent = '';
    const chainId = chainSel.value;
    const chain = Cat.chain(chainId);
    if (!chain) return (err.textContent = 'Elegí la cadena; si no existe, cargala antes con «Cadena»');
    if (!point) return (err.textContent = 'Ubicá la sucursal en el mapa por su dirección o con tu GPS');
    if (point.lat > -21 || point.lat < -56 || point.lng > -53 || point.lng < -74) return (err.textContent = 'La ubicación está fuera de Argentina');
    const dup = Cat.stores().find((s) => s.chainId === chainId && Geo.distanceKm(point, s) < 0.05);
    if (dup) return (err.textContent = `Ya existe «${dup.name}» a menos de 50 m`);
    const addrText = addr.value.trim() || 'Ubicada por GPS';
    const locality = addrText.split(',').slice(1).join(',').trim();
    const store = { id: `man-${crypto.randomUUID().slice(0, 8)}`, chainId, name: `${chain.name} ${branch.value.trim() || locality || ''}`.trim(), lat: Number(point.lat.toFixed(6)), lng: Number(point.lng.toFixed(6)), address: addrText.split(',')[0], barrio: locality, manual: true, createdBy: session.reporterId, createdAt: Date.now() };
    onDraft({ what: 'sucursal', store, addrText });
  } }, 'Ver borrador');
  return h(
    'div',
    { class: 'stack' },
    field('Cadena', chainSel, null, 'La sucursal comparte las promociones de su cadena. Si la cadena no existe, cargala antes con «Cadena».'),
    field('Nombre de la sucursal (opcional)', branch, 'Si lo dejás vacío se usa la localidad'),
    field('Dirección', addr, 'Calle y altura, localidad. Presioná Enter o «Ubicar».', 'Se busca en el servicio oficial Georef y en OpenStreetMap (requiere conexión).'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-secondary', onclick: geocode, 'data-tip': 'Busca la dirección escrita y te deja elegir el resultado correcto' }, icon('search', { size: 18 }), 'Ubicar dirección'), h('button', { type: 'button', class: 'btn btn-ghost', 'data-tip': 'Usa tu posición actual (ideal si estás en el local)', onclick: async () => {
      try {
        const p = await Geo.gpsPosition();
        setPoint(p, `mi ubicación (±${Math.round(p.accuracy)} m)`);
      } catch (e) {
        toast(e.message, 'error');
      }
    } }, icon('gps', { size: 18 }), 'Estoy en el local')),
    results,
    locOut,
    err,
    h('div', { class: 'row end' }, save)
  );
}

// ---------- Producto o marca ----------
export function productForm(onDraft) {
  const gens = Cat.generics().sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const cats = Cat.categories();
  let mode = 'existing';
  const genQ = h('input', { class: 'input', type: 'search', placeholder: 'Ej.: sal fina, leche entera…' });
  const genList = h('ul', { class: 'pick-list compact' });
  let generic = null;
  const genChosen = h('p', { class: 'loc-chosen' }, 'Ningún genérico elegido');
  genQ.addEventListener('input', () => {
    const n = norm(genQ.value.trim());
    clear(genList);
    if (!n) return;
    for (const g of gens.filter((g) => norm(`${g.name} ${g.category}`).includes(n)).slice(0, 15))
      genList.append(h('li', {}, h('button', { type: 'button', class: 'pick-item', onclick: () => {
        generic = g;
        genChosen.textContent = `Genérico: ${g.name} ${g.presentation} (${g.category}) · ${g.count} marca(s)`;
        clear(genList);
      } }, icon('layers', { size: 18 }), h('span', {}, h('strong', {}, `${g.name} ${g.presentation}`), h('small', {}, `${g.category} · ${g.count} marca(s)`)))));
  });
  const gName = h('input', { class: 'input', maxlength: 60, placeholder: 'Ej.: Sal marina' });
  const gCat = h('select', { class: 'input' }, [...cats.map((c) => h('option', { value: c }, c)), h('option', { value: '__new' }, '+ Otra categoría…')]);
  const gCatNew = h('input', { class: 'input', maxlength: 30, placeholder: 'Nombre de la categoría', hidden: true });
  gCat.addEventListener('change', () => (gCatNew.hidden = gCat.value !== '__new'));
  const gQty = h('input', { type: 'number', class: 'input', min: 0.001, step: 'any', inputmode: 'decimal', placeholder: '500' });
  const gUnit = h('select', { class: 'input' }, UNITS.map(([v, l]) => h('option', { value: v }, l)));
  const existingBox = h('div', { class: 'stack' }, field('Producto genérico existente', genQ, null, 'El genérico agrupa las marcas equivalentes (misma categoría, presentación y unidad) para poder compararlas y sustituirlas.'), genList, genChosen);
  const newBox = h('div', { class: 'stack', hidden: true }, field('Nombre genérico (sin marca)', gName), h('div', { class: 'grid2' }, field('Categoría', gCat), field('Cantidad', gQty)), gCatNew, field('Unidad', gUnit));
  const modeSel = h('div', { class: 'segmented', role: 'radiogroup' });
  for (const [v, l, tip] of [
    ['existing', 'Marca nueva de un producto existente', 'Por ejemplo, otra marca de «Sal fina 500 g»'],
    ['new', 'Producto nuevo', 'Un producto que todavía no existe en ninguna marca'],
  ]) {
    const id = `pmode-${v}`;
    modeSel.append(h('div', { class: 'seg-opt' }, h('input', { type: 'radio', name: 'pmode', id, checked: v === mode, onchange: () => ((mode = v), (existingBox.hidden = v !== 'existing'), (newBox.hidden = v !== 'new')) }), h('label', { for: id, 'data-tip': tip }, l)));
  }
  const brand = h('input', { class: 'input', maxlength: 40, placeholder: 'Ej.: Celusal (o «Sin marca»)' });
  const ean = h('input', { class: 'input mono', inputmode: 'numeric', maxlength: 14, placeholder: '7790000000000' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const save = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => {
    err.textContent = '';
    const b = brand.value.trim() || 'Sin marca';
    let code = ean.value.replace(/\D/g, '');
    if (code && !validEan(code)) return (err.textContent = 'El código de barras no es válido (dígito verificador incorrecto)');
    if (code && Cat.product(code)) return (err.textContent = `Ese código ya existe: ${Cat.product(code).name}`);
    if (!code) code = internalEan();
    let base;
    if (mode === 'existing') {
      if (!generic) return (err.textContent = 'Elegí el producto genérico');
      const ref = Cat.productsByGeneric(generic.key)[0];
      if (Cat.productsByGeneric(generic.key).some((p) => norm(p.brand) === norm(b))) return (err.textContent = `La marca «${b}» ya existe para ese producto`);
      base = { generic: ref.generic, genericName: ref.genericName, category: ref.category, presentation: ref.presentation, qty: ref.qty, unit: ref.unit };
    } else {
      const name = gName.value.trim();
      const cat = gCat.value === '__new' ? gCatNew.value.trim() : gCat.value;
      const qty = Number(gQty.value);
      if (name.length < 3) return (err.textContent = 'Escribí el nombre genérico del producto');
      if (!cat) return (err.textContent = 'Indicá la categoría');
      if (!(qty > 0)) return (err.textContent = 'Indicá la cantidad de la presentación');
      const unit = gUnit.value;
      const presentation = `${String(qty).replace('.', ',')} ${unit === 'l' ? 'L' : unit}`;
      const key = `man-${slug(name)}-${slug(presentation)}`;
      if (Cat.productsByGeneric(key).length) return (err.textContent = 'Ese producto ya existe: usá «Marca nueva de un producto existente»');
      base = { generic: key, genericName: name, category: cat, presentation, qty, unit };
    }
    const product = { id: code, ...base, brand: b, name: b === 'Sin marca' ? `${base.genericName} ${base.presentation}` : `${base.genericName} ${b} ${base.presentation}`, basePrice: 0, brandMult: 1, manual: true, createdBy: session.reporterId, createdAt: Date.now() };
    onDraft({ what: 'producto', product });
  } }, 'Ver borrador');
  return h('div', { class: 'stack' }, modeSel, existingBox, newBox, field('Marca', brand), field('Código de barras (opcional)', ean, 'Si no lo cargás se genera un código interno.', 'EAN-13 de la etiqueta. Se valida el dígito verificador.'), err, h('div', { class: 'row end' }, save));
}

