// CU-08 Consultar Reportes: índices por marca y por sucursal o cadena (canasta general o lista propia), indicadores de la zona
// (agregados y anónimos) y estadísticas personales «Mis compras» (A-2).
import { HELP } from '../ui/help.js';
import { h, icon, clear } from '../ui/dom.js';
import { pageHeader, card, segmented, field, spinner, steps } from '../ui/components.js';
import { locationControl } from '../ui/location.js';
import { lineChart, barChart } from '../ui/charts.js';
import { svgMap } from '../ui/map.js';
import * as Cat from '../data/catalog.js';
import * as L from '../app/listsvc.js';
import * as UD from '../core/userdata.js';
import { distanceKm } from '../core/geo.js';
import { pctFmt, money } from '../core/engine.js';
import { session } from '../app/session.js';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const monthLabel = (k) => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;

function monthKeys(n) {
  const d = new Date();
  const out = [];
  for (let i = n; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/** Serie mensual promedio por producto dentro de la zona (agregada, sin datos personales). */
async function monthlySeries(productId, zoneIds, months) {
  const recs = (await Cat.historyForProduct(productId)).filter((r) => zoneIds.has(r.storeId));
  const by = new Map(months.map((m) => [m, []]));
  for (const r of recs) by.get(r.date.slice(0, 7))?.push(r.price);
  return { values: months.map((m) => (by.get(m).length ? by.get(m).reduce((a, b) => a + b, 0) / by.get(m).length : null)), n: recs.filter((r) => by.has(r.date.slice(0, 7))).length };
}

/** Canasta general: dos productos por rubro (cualquier marca), cantidad 1. */
function generalBasket() {
  const byCat = new Map();
  for (const g of Cat.generics().sort((a, b) => a.name.localeCompare(b.name, 'es'))) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    if (byCat.get(g.category).length < 2) byCat.get(g.category).push({ generic: g.key, productId: null, qty: 1 });
  }
  return [...byCat.values()].flat();
}

export async function render() {
  const st = { type: 'marca', months: 12, radiusKm: 5, unit: 'sucursal', basket: 'general' };
  const inLists = L.activeLists().flatMap((l) => L.currentItems(l).map((i) => i.generic));
  const gens = Cat.generics().filter((g) => g.count > 1).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  st.generic = gens.find((g) => inLists.includes(g.key))?.key || gens[0]?.key;

  const out = h('div', { 'aria-live': 'polite' });
  const loc = locationControl({ name: 'loc-rep', label: 'Zona del reporte' });
  const genSel = h('select', { class: 'input', onchange: (e) => (st.generic = e.target.value) }, gens.map((g) => h('option', { value: g.key, selected: g.key === st.generic }, `${g.name} ${g.presentation}`)));
  const genField = field('Producto', genSel);
  const period = h('select', { class: 'input', onchange: (e) => (st.months = Number(e.target.value)) }, [3, 6, 12].map((m) => h('option', { value: m, selected: m === st.months }, `${m} meses`)));
  const radius = h('input', { type: 'number', class: 'input', min: 1, max: 30, value: st.radiusKm, inputmode: 'numeric', onchange: (e) => (st.radiusKm = Math.min(30, Math.max(1, +e.target.value || 5))) });

  const go = async () => {
    clear(out).append(spinner('Calculando…'));
    if (st.type === 'mias') return myPurchases(monthKeys(st.months)); // A-2
    let point;
    try {
      point = await loc.resolve(); // paso 2: SF-01
    } catch (e) {
      // E-1: SF-01 informa que la ubicación no es válida; vuelve al paso 1
      clear(out).append(h('div', { class: 'card error', role: 'alert' }, h('strong', {}, 'Ubicación no válida'), h('p', {}, `${e.message} Volvé a definir el reporte.`), steps('CU-08 · E-1')));
      return;
    }
    // Paso 3: series del histórico de la zona, agregadas y anónimas
    let zone = Cat.stores().filter((s) => distanceKm(point, s) <= st.radiusKm);
    let limited = null;
    if (zone.length < 3) {
      // A-1: muestra insuficiente → amplía la zona a las sucursales más cercanas y marca baja confiabilidad
      const sorted = Cat.stores().map((s) => ({ s, d: distanceKm(point, s) })).sort((a, b) => a.d - b.d);
      zone = sorted.slice(0, 8).map((x) => x.s);
      limited = `Pocas sucursales en ${st.radiusKm} km: se usaron las ${zone.length} más cercanas (hasta ${Math.round(sorted[Math.min(7, sorted.length - 1)].d)} km). Baja confiabilidad.`;
    }
    const zoneIds = new Set(zone.map((s) => s.id));
    const months = monthKeys(st.months);
    const updated = (await Cat.meta.get('lastSync')) || '—';
    // Pasos 4 y 5: cálculo y visualización con su explicación
    if (st.type === 'marca') await brandReport(point, zoneIds, months, limited, updated);
    else if (st.type === 'comercio') await storeReport(zone, months, limited, updated);
    else {
      await categoryReport(zoneIds, months, limited, updated);
      out.append(await promoMapCard(point, zone, limited, updated));
    }
  };

  // Índice de una sucursal o de una cadena: costo de la canasta del mes ÷ costo del mes base × 100
  async function storeReport(zone, months, limited, updated) {
    const list = st.basket !== 'general' ? L.getList(st.basket) : null;
    const items = list ? L.currentItems(list) : generalBasket();
    const units = st.unit === 'cadena' ? [...new Set(zone.map((s) => s.chainId))].map((cid) => ({ id: cid, name: `Cadena ${Cat.chain(cid)?.name || cid}`, stores: new Set(zone.filter((s) => s.chainId === cid).map((s) => s.id)) })) : zone.map((s) => ({ id: s.id, name: s.name, stores: new Set([s.id]) }));
    // precio promedio mensual de cada ítem en cada unidad (sucursal o cadena)
    const hist = new Map();
    for (const it of items) {
      const prods = it.productId ? [Cat.product(it.productId)] : Cat.productsByGeneric(it.generic);
      hist.set(it, (await Promise.all(prods.map((p) => Cat.historyForProduct(p.id)))).flat());
    }
    let n = 0;
    const rows = [];
    for (const u of units) {
      const perItem = items.map((it) => {
        const by = new Map(months.map((m) => [m, []]));
        for (const r of hist.get(it)) if (u.stores.has(r.storeId)) by.get(r.date.slice(0, 7))?.push(r.price);
        return months.map((m) => (by.get(m).length ? by.get(m).reduce((a, b) => a + b, 0) / by.get(m).length : null));
      });
      // sólo los ítems con precio en el mes base y en el último mes con datos, para que la canasta sea comparable;
      // un mes sin observación toma el último precio conocido del ítem
      const base = months.findIndex((_, mi) => perItem.some((v) => v[mi] != null));
      if (base < 0) continue;
      const lastIdx = months.reduce((acc, _, mi) => (perItem.some((v) => v[mi] != null) ? mi : acc), base);
      const usable = items.map((it, i) => ({ it, v: perItem[i] })).filter((x) => x.v[base] != null && x.v[lastIdx] != null);
      if (!usable.length || lastIdx === base) continue;
      n += usable.reduce((a, x) => a + x.v.filter((y) => y != null).length, 0);
      const filled = usable.map((x) => {
        let lastV = null;
        return x.v.map((y, mi) => (mi < base ? null : (lastV = y ?? lastV)));
      });
      const cost = months.map((_, mi) => (mi < base || mi > lastIdx ? null : usable.reduce((a, x, k) => a + filled[k][mi] * x.it.qty, 0)));
      const b0 = cost[base];
      rows.push({ name: u.name, values: cost.map((c) => (c != null ? (c / b0) * 100 : null)), raw: cost, baseIdx: base, lastIdx, items: usable.length, last: (cost[lastIdx] / b0) * 100 });
    }
    rows.sort((a, b) => a.last - b.last);
    const ex = rows[0];
    const top = rows.slice(0, 8);
    clear(out).append(
      card(
        h('h2', { class: 'h3' }, `Índice por ${st.unit === 'cadena' ? 'cadena' : 'sucursal'} · ${list ? `lista «${L.currentVersion(list).name}»` : 'canasta general'}`),
        h('p', { class: 'muted small' }, `Base 100 = costo de la canasta en el primer mes con datos · ${months.length - 1} meses · ${items.length} producto(s) en la canasta`),
        limited ? h('p', { class: 'notice warn' }, icon('alert'), limited) : null,
        top.length ? lineChart({ series: top.map((r) => ({ name: r.name.length > 22 ? r.name.slice(0, 21) + '…' : r.name, values: r.values })), labels: months.map(monthLabel), yFormat: (v) => v.toFixed(0), baseline: 100, ariaLabel: 'Índice de la canasta por comercio' }) : h('p', {}, 'Sin datos suficientes en la zona.'),
        rows.length ? h('div', { class: 'banner good' }, icon('star'), h('div', {}, h('strong', {}, `Menor suba: ${rows[0].name}`), h('span', {}, `${pctFmt(rows[0].last - 100)} en el período${rows.length > 1 ? `, contra ${pctFmt(rows.at(-1).last - 100)} de ${rows.at(-1).name}` : ''}.`))) : null,
        rows.length ? h('details', { open: true }, h('summary', {}, 'Ranking de menor suba'), h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, st.unit === 'cadena' ? 'Cadena' : 'Sucursal'), h('th', {}, 'Mes base'), h('th', { class: 'num' }, 'Costo base'), h('th', { class: 'num' }, 'Costo actual'), h('th', { class: 'num' }, 'Índice'))), h('tbody', {}, rows.map((r, i) => h('tr', { class: i === 0 ? 'best' : '' }, h('td', {}, i === 0 ? '★' : String(i + 1)), h('td', {}, r.name, h('small', { class: 'block muted' }, `${r.items} producto(s) con datos`)), h('td', {}, monthLabel(months[r.baseIdx])), h('td', { class: 'num' }, money(r.raw[r.baseIdx])), h('td', { class: 'num' }, money(r.raw[r.lastIdx])), h('td', { class: 'num' }, r.last.toFixed(1).replace('.', ','))))))) : null,
        ex
          ? h(
              'details',
              { class: 'explain' },
              h('summary', {}, icon('info', { size: 16 }), ' ¿Cómo se calcula?'),
              h('p', {}, 'Para cada mes se suma el costo de la canasta (precio promedio de lista de cada producto en esa sucursal o cadena × su cantidad). Se usan sólo los productos con precio en el mes base y en el último mes con datos, para que la canasta sea la misma en todo el período; si en un mes no hubo observación se toma el último precio conocido.'),
              h('p', { class: 'mono' }, 'Índice del mes = costo de la canasta del mes ÷ costo del mes base × 100'),
              h('p', {}, h('strong', {}, 'Ejemplo con estos datos: '), `la canasta en ${ex.name} costaba ${money(ex.raw[ex.baseIdx])} en ${monthLabel(months[ex.baseIdx])} (base 100) y ${money(ex.raw[ex.lastIdx])} en ${monthLabel(months[ex.lastIdx])}: ${money(ex.raw[ex.lastIdx])} ÷ ${money(ex.raw[ex.baseIdx])} × 100 = ${ex.last.toFixed(1).replace('.', ',')}.`)
            )
          : null,
        h('p', { class: 'muted small' }, `Actualizado: ${updated} · muestra: ${n.toLocaleString('es-AR')} precios mensuales · datos agregados y anónimos`)
      )
    );
  }

  async function brandReport(point, zoneIds, months, limited, updated) {
    const prods = Cat.productsByGeneric(st.generic);
    const series = [];
    let n = 0;
    for (const p of prods) {
      const m = await monthlySeries(p.id, zoneIds, months);
      n += m.n;
      const first = m.values.find((v) => v != null);
      series.push({ name: p.brand, product: p, values: m.values.map((v) => (v != null && first ? (v / first) * 100 : null)), raw: m.values });
    }
    const valid = series.filter((x) => x.values.filter((v) => v != null).length >= 2);
    const lim = [limited, valid.length < series.length || n < 20 ? 'Historia o muestra insuficiente para algunas marcas: período ajustado a los datos disponibles (baja confiabilidad).' : null].filter(Boolean);
    const ranking = valid.map((x) => ({ ...x, last: x.values.filter((v) => v != null).at(-1) })).sort((a, b) => a.last - b.last);
    const g = Cat.productsByGeneric(st.generic)[0];
    const baseIdx = (r) => r.raw.findIndex((v) => v != null);
    const table = h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Marca'), h('th', {}, 'Mes base'), h('th', { class: 'num' }, 'Precio base'), h('th', { class: 'num' }, 'Precio actual'), h('th', { class: 'num' }, 'Índice'), h('th', { class: 'num' }, 'Suba'))), h('tbody', {}, ranking.map((r, i) => h('tr', { class: i === 0 ? 'best' : '' }, h('td', {}, i === 0 ? '★' : String(i + 1)), h('td', {}, r.name), h('td', {}, monthLabel(months[baseIdx(r)])), h('td', { class: 'num' }, money(r.raw[baseIdx(r)])), h('td', { class: 'num' }, money(r.raw.filter((v) => v != null).at(-1))), h('td', { class: 'num' }, r.last.toFixed(1).replace('.', ',')), h('td', { class: 'num' }, pctFmt(r.last - 100))))));
    const ex = ranking[0];
    const explain = ex
      ? h(
          'details',
          { class: 'explain' },
          h('summary', {}, icon('info', { size: 16 }), ' ¿Cómo se calcula el índice?'),
          h('p', {}, 'Para cada marca se toma el ', h('strong', {}, 'precio promedio de cada mes'), ' entre todas las sucursales de la zona (precios de lista observados: fuentes abiertas, tickets, aportes en sucursal y cargas manuales; sin promociones). El índice compara cada mes con el ', h('strong', {}, 'mes base'), ', que es el primer mes del período con datos de esa marca:'),
          h('p', { class: 'mono' }, 'Índice del mes = precio promedio del mes ÷ precio promedio del mes base × 100'),
          h('p', {}, 'La suba del período es el índice del último mes menos 100. Es un índice de precio simple por producto (no pondera por consumo, por eso no es el IPC del INDEC).'),
          h('p', {}, h('strong', {}, 'Ejemplo con estos datos: '), `${ex.name} costaba en promedio ${money(ex.raw[baseIdx(ex)])} en ${monthLabel(months[baseIdx(ex)])} (base 100) y ${money(ex.raw.filter((v) => v != null).at(-1))} en ${monthLabel(months.at(-1))}: ${money(ex.raw.filter((v) => v != null).at(-1))} ÷ ${money(ex.raw[baseIdx(ex)])} × 100 = ${ex.last.toFixed(1).replace('.', ',')} → subió ${pctFmt(ex.last - 100)}.`)
        )
      : null;
    clear(out).append(
      card(
        h('h2', { class: 'h3' }, `Evolución de precios: ${g.genericName} ${g.presentation}`),
        h('p', { class: 'muted small' }, `Índice base 100 = precio promedio del primer mes con datos · ${months.length - 1} meses · ${zoneIds.size} sucursales`),
        explain,
        lim.map((t) => h('p', { class: 'notice warn' }, icon('alert'), t)),
        valid.length ? lineChart({ series: valid.map((v) => ({ name: v.name, values: v.values })), labels: months.map(monthLabel), yFormat: (v) => v.toFixed(0), baseline: 100, ariaLabel: 'Índice de precios por marca' }) : h('p', {}, 'Sin datos suficientes.'),
        ranking.length ? h('div', { class: 'banner good' }, icon('star'), h('div', {}, h('strong', {}, `Marca más estable: ${ranking[0].name}`), h('span', {}, `Subió ${pctFmt(ranking[0].last - 100)} en el período${ranking.length > 1 ? `, contra ${pctFmt(ranking.at(-1).last - 100)} de ${ranking.at(-1).name}` : ''}.`))) : null,
        h('details', { open: true }, h('summary', {}, 'Ranking de menor suba (tabla)'), table),
        ranking.length ? h('p', { class: 'small' }, '¿Querés premiar a la marca más estable? ', h('a', { href: '#/listas' }, 'Cambiala en tus listas'), ' desde el selector de marca de cada ítem.') : null,
        h('p', { class: 'muted small' }, `Actualizado: ${updated} · muestra: ${n.toLocaleString('es-AR')} precios observados · datos agregados y anónimos`)
      )
    );
  }

  async function categoryReport(zoneIds, months, limited, updated) {
    const byCat = new Map();
    let n = 0;
    for (const p of Cat.products()) {
      const m = await monthlySeries(p.id, zoneIds, months);
      const vals = m.values.filter((v) => v != null);
      if (vals.length < 2) continue;
      n += m.n;
      if (!byCat.has(p.category)) byCat.set(p.category, []);
      byCat.get(p.category).push(vals.at(-1) / vals[0] - 1);
    }
    const rows = [...byCat.entries()].map(([label, arr]) => ({ label, value: (arr.reduce((a, b) => a + b, 0) / arr.length) * 100, note: `(${arr.length} prod.)` })).sort((a, b) => b.value - a.value);
    const avg = rows.length ? rows.reduce((a, r) => a + r.value, 0) / rows.length : 0;
    clear(out).append(
      card(
        h('h2', { class: 'h3' }, `Variación de precios por rubro (${months.length - 1} meses)`),
        limited ? h('p', { class: 'notice warn' }, icon('alert'), limited) : null,
        rows.length ? barChart({ rows, format: (v) => pctFmt(v), ariaLabel: 'Variación por rubro' }) : h('p', {}, 'Sin datos suficientes.'),
        rows.length ? h('p', {}, `Promedio de la zona: ${pctFmt(avg)}. Mayor suba: ${rows[0].label}; menor suba: ${rows.at(-1).label}.`) : null,
        h('details', { class: 'explain' }, h('summary', {}, icon('info', { size: 16 }), ' ¿Cómo se calcula?'), h('p', {}, 'Para cada producto: variación = precio promedio del último mes ÷ precio promedio del primer mes con datos − 1 (precios de lista de la zona). La variación del rubro es el promedio simple de las variaciones de sus productos; el número entre paréntesis indica cuántos productos entran en el cálculo. No pondera por cantidades consumidas.'), h('p', {}, 'Ejemplo: si en «Lácteos» la leche subió 12 %, el yogur 8 % y el queso 16 %, la variación del rubro es (12 + 8 + 16) ÷ 3 = 12 %.')),
        h('p', { class: 'muted small' }, `Actualizado: ${updated} · muestra: ${n.toLocaleString('es-AR')} precios · ${zoneIds.size} sucursales · agregado y anónimo`)
      )
    );
  }

  async function promoMapCard(point, zone, limited, updated) {
    const { prices } = await Cat.currentForStores(zone.map((s) => s.id));
    const byProduct = new Map();
    for (const r of prices.values()) {
      if (!byProduct.has(r.productId)) byProduct.set(r.productId, []);
      byProduct.get(r.productId).push(r.price);
    }
    const median = new Map([...byProduct.entries()].map(([k, arr]) => [k, [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)]]));
    const rows = zone.map((s) => {
      const mine = [...prices.values()].filter((r) => r.storeId === s.id);
      const diff = mine.length ? (mine.reduce((a, r) => a + r.price / median.get(r.productId), 0) / mine.length - 1) * 100 : 0;
      return { s, diff, promos: Cat.promosForStore(s.id).length, n: mine.length };
    });
    const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.diff)));
    // divergente azul (más barato) ↔ gris ↔ rojo (más caro)
    const color = (d) => {
      const t = Math.max(-1, Math.min(1, d / maxAbs));
      const mid = [140, 139, 135];
      const end = t < 0 ? [42, 120, 214] : [227, 73, 72];
      const u = Math.abs(t);
      return `rgb(${mid.map((m, i) => Math.round(m + (end[i] - m) * u)).join(',')})`;
    };
    const radiusKm = Math.max(st.radiusKm, ...zone.map((s) => distanceKm(point, s))) || st.radiusKm;
    return card(
        h('h2', { class: 'h3' }, 'Mapa de promociones y precios diferenciados'),
        svgMap({ center: point, radiusKm: Math.min(30, Math.ceil(radiusKm)), labels: 'all', markers: rows.map((r) => ({ id: r.s.id, lat: r.s.lat, lng: r.s.lng, name: r.s.name.length > 24 ? r.s.name.slice(0, 23) + '…' : r.s.name, fill: color(r.diff), label: r.promos, title: `${r.s.name}: ${r.promos} promociones · ${r.diff >= 0 ? '+' : ''}${r.diff.toFixed(1)} % vs. mediana` })), caption: 'Número = promociones vigentes · color: azul más barato, gris en la mediana, rojo más caro' }),
        h('div', { class: 'legend' }, h('span', {}, `−${maxAbs.toFixed(0)} %`), h('span', { class: 'legend-bar diverging' }), h('span', {}, `+${maxAbs.toFixed(0)} %`)),
        h('details', { class: 'explain' }, h('summary', {}, icon('info', { size: 16 }), ' ¿Cómo se calcula?'), h('p', {}, 'Para cada producto se calcula la mediana de sus precios vigentes en la zona. La diferencia de una sucursal es el promedio de (su precio ÷ mediana − 1) en todos los productos que tiene. Ejemplo: −5 % significa que, en promedio, sus precios están 5 % por debajo de la mediana de la zona. El número del marcador es la cantidad de promociones vigentes de esa sucursal.')),
        h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Sucursal'), h('th', { class: 'num' }, 'Promos'), h('th', { class: 'num' }, 'Dif. vs mediana'))), h('tbody', {}, rows.sort((a, b) => a.diff - b.diff).map((r) => h('tr', {}, h('td', {}, r.s.name), h('td', { class: 'num' }, String(r.promos)), h('td', { class: 'num' }, `${r.diff >= 0 ? '+' : ''}${r.diff.toFixed(1)} %`))))),
        h('p', { class: 'muted small' }, `Actualizado: ${updated} · ${prices.size.toLocaleString('es-AR')} precios vigentes · agregado y anónimo`)
    );
  }

  // A-2: estadísticas personales a partir de los tickets propios (datos cifrados del usuario)
  function myPurchases(months) {
    const act = UD.get('activity');
    const since = `${months[0]}-01`;
    const tks = act.tickets.filter((t) => t.date >= since);
    const detailed = tks.filter((t) => t.items);
    const myIssuers = UD.get('profile').payments.map((p) => p.issuer);
    if (!tks.length) {
      // E-2: sin tickets propios en el período → cómo habilitarse para cargarlos (CU-05 y CU-06)
      clear(out).append(card(h('h2', { class: 'h3' }, 'Mis compras'), h('p', {}, 'No tenés tickets registrados en este período. Las estadísticas se arman con los tickets de tus compras (precios pagados, promociones aprovechadas y medio de pago).'), h('ol', { class: 'how' }, h('li', {}, 'Habilitate como Colaborador nivel 1 en «Mi perfil» → «Colaboración».'), h('li', {}, 'Cargá cada ticket en «Aportar datos» → «Ticket de compra».')), h('div', { class: 'row' }, h('a', { class: 'btn btn-secondary', href: '#/perfil?s=colaboracion' }, 'Ir a «Colaboración»'), h('a', { class: 'btn btn-primary', href: '#/aportar?canal=ticket' }, icon('ticket'), 'Cargar un ticket')), steps('CU-08 · E-2')));
      return;
    }
    const spent = tks.reduce((a, t) => a + (t.total || 0), 0);
    const promoSave = detailed.reduce((a, t) => a + t.items.reduce((b, i) => b + (i.discount || 0), 0), 0);
    const paySave = detailed.reduce((a, t) => a + (t.payDiscount || 0), 0);
    const gross = spent + promoSave + paySave;
    const byPay = new Map();
    for (const t of tks) {
      const k = t.payment || 'Sin indicar';
      const r = byPay.get(k) || { n: 0, spent: 0, disc: 0 };
      r.n++;
      r.spent += t.total || 0;
      r.disc += t.payDiscount || 0;
      byPay.set(k, r);
    }
    const promos = new Map();
    for (const t of detailed) for (const i of t.items.filter((x) => x.promo)) {
      const r = promos.get(i.promo) || { n: 0, save: 0 };
      r.n++;
      r.save += i.discount || 0;
      promos.set(i.promo, r);
    }
    const byStore = new Map();
    for (const t of tks) byStore.set(t.storeId, (byStore.get(t.storeId) || 0) + (t.total || 0));
    const advice = [];
    for (const iss of myIssuers) {
      const r = byPay.get(iss);
      if (!r) advice.push(`No usaste ${iss} en el período. Si no te da beneficios en tus comercios, podrías evaluar si te conviene mantenerlo.`);
      else if (!r.disc) advice.push(`Usaste ${iss} en ${r.n} compra(s) sin ningún descuento. Revisá los días de descuento de ese medio o si te conviene mantenerlo.`);
    }
    const best = [...byPay.entries()].filter(([, r]) => r.disc > 0).sort((a, b) => b[1].disc / (b[1].spent + b[1].disc) - a[1].disc / (a[1].spent + a[1].disc))[0];
    if (best) advice.unshift(`El medio de pago que más te devolvió fue ${best[0]}: ${pctFmt((best[1].disc / (best[1].spent + best[1].disc)) * 100)} de lo comprado con él.`);
    const kpi = (label, value, sub) => h('div', { class: 'kpi' }, h('small', {}, label), h('strong', {}, value), sub ? h('small', {}, sub) : null);
    clear(out).append(
      card(
        h('h2', { class: 'h3' }, `Mis compras (${months.length - 1} meses)`),
        h('div', { class: 'kpis' }, kpi('Compras registradas', String(tks.length)), kpi('Gasto total', money(spent)), kpi('Ahorro por promociones', money(promoSave), gross ? pctFmt((promoSave / gross) * 100) : null), kpi('Ahorro por medios de pago', money(paySave), gross ? pctFmt((paySave / gross) * 100) : null), kpi('Puntos de colaboración', String(session.account.points || 0))),
        h('h3', { class: 'h4' }, 'Por medio de pago'),
        h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Medio'), h('th', { class: 'num' }, 'Compras'), h('th', { class: 'num' }, 'Gasto'), h('th', { class: 'num' }, 'Descuentos'), h('th', { class: 'num' }, 'Beneficio'))), h('tbody', {}, [...byPay.entries()].sort((a, b) => b[1].spent - a[1].spent).map(([k, r]) => h('tr', {}, h('td', {}, k), h('td', { class: 'num' }, String(r.n)), h('td', { class: 'num' }, money(r.spent)), h('td', { class: 'num' }, money(r.disc)), h('td', { class: 'num' }, pctFmt((r.disc / (r.spent + r.disc || 1)) * 100)))))),
        promos.size ? h('div', {}, h('h3', { class: 'h4' }, 'Promociones aprovechadas'), h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Promoción'), h('th', { class: 'num' }, 'Veces'), h('th', { class: 'num' }, 'Ahorro'))), h('tbody', {}, [...promos.entries()].sort((a, b) => b[1].save - a[1].save).map(([k, r]) => h('tr', {}, h('td', {}, k), h('td', { class: 'num' }, String(r.n)), h('td', { class: 'num' }, money(r.save))))))) : null,
        h('h3', { class: 'h4' }, 'Dónde comprás'),
        barChart({ rows: [...byStore.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ label: Cat.store(id)?.name || 'Comercio eliminado', value: v })), format: (v) => money(v), ariaLabel: 'Gasto por comercio' }),
        advice.length ? h('div', { class: 'banner' }, icon('info'), h('div', {}, h('strong', {}, 'Para decidir'), h('ul', { class: 'bullets' }, advice.map((a) => h('li', {}, a))))) : null,
        h('details', { class: 'explain' }, h('summary', {}, icon('info', { size: 16 }), ' ¿De dónde salen estos datos?'), h('p', {}, 'De tus tickets registrados en «Aportar datos»: total pagado, descuentos por promoción de cada línea y el descuento o reintegro del medio de pago. Beneficio = descuentos ÷ (gasto + descuentos). Los datos son privados: están cifrados en este dispositivo y no se comparten.')),
        detailed.length < tks.length ? h('p', { class: 'muted small' }, `${tks.length - detailed.length} ticket(s) antiguos no tienen detalle de promociones ni medio de pago.`) : null
      )
    );
  }

  const zoneBox = h('div', {});
  const basketSel = h('select', { class: 'input', onchange: (e) => (st.basket = e.target.value) }, h('option', { value: 'general' }, 'Canasta general (2 productos por rubro)'), L.activeLists().map((l) => h('option', { value: l.id }, `Mi lista: ${L.currentVersion(l).name}`)));
  const unitSeg = segmented('runit', [
    { value: 'sucursal', label: 'Sucursales', tip: 'Índice de cada sucursal de la zona' },
    { value: 'cadena', label: 'Cadenas', tip: 'Índice de cada cadena completa (sus sucursales de la zona)' },
  ], st.unit, (v) => (st.unit = v));
  const storeBox = h('div', { class: 'stack', hidden: true }, unitSeg, field('Canasta', basketSel, null, 'La canasta general o una de tus listas.'));
  // Paso 1: tipo de reporte, período, radio y forma de ubicarse
  const typeSeg = segmented('rtype', [
    { value: 'marca', label: 'Por marca', tip: 'Índice de precios de cada marca de un producto' },
    { value: 'comercio', label: 'Sucursal o cadena', tip: 'Índice de una sucursal o de una cadena completa sobre la canasta general o una de tus listas' },
    { value: 'zona', label: 'Indicadores de la zona', tip: 'Variación de precios por rubro y mapa de promociones' },
    { value: 'mias', label: 'Mis compras', tip: 'Tus gastos, promociones aprovechadas y beneficios por medio de pago' },
  ], st.type, (v) => ((st.type = v), (genField.hidden = v !== 'marca'), (storeBox.hidden = v !== 'comercio'), (zoneBox.hidden = v === 'mias')));

  zoneBox.append(field('Radio de la zona (km)', radius), loc.el);
  return h(
    'div',
    { class: 'page' },
    pageHeader('Reportes', { subtitle: 'Índices por marca, sucursal o cadena, indicadores de la zona y tus compras', help: HELP.reports }),
    card(typeSeg, genField, storeBox, field('Período', period), zoneBox, h('button', { class: 'btn btn-primary btn-block', onclick: go }, icon('chart'), 'Ver reporte')),
    out,
    steps('CU-08 · pasos 1–5 · A-1 · A-2 · E-1 · E-2')
  );
}
