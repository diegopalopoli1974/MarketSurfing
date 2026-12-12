// CU-09 Sincronizar Fuentes de Precios Abiertos: adaptadores intercambiables por fuente (RNF-11).
// El Planificador de tareas la dispara una vez por día al abrir la app; el Administrador puede ejecutarla por fuente.
import * as Cat from '../data/catalog.js';
import { rng, dayKey, buildPromos } from '../data/demo-seed.js';
import { importSepa } from '../data/sepa.js';

/** Adaptador de demostración: simula la publicación diaria de Precios Claros. */
export const DemoAdapter = {
  id: 'demo',
  name: 'Fuente de demostración (simula Precios Claros / APIs de cadenas)',
  async fetch() {
    const today = dayKey();
    const r = rng(`sync-${today}-${Date.now()}`);
    const stores = Cat.stores().map((s) => s.id);
    const { prices } = await Cat.currentForStores(stores);
    const out = [];
    for (const rec of prices.values()) {
      if (rec.source !== 'demo' && rec.source !== 'sepa-demo') continue;
      if (r() < 0.12) {
        const change = 1 + (r() * 0.14 - 0.06); // -6 % a +8 %
        out.push({ storeId: rec.storeId, productId: rec.productId, price: Math.max(50, Math.round((rec.price * change) / 10) * 10), date: today, source: 'demo' });
      }
    }
    const promos = buildPromos(Cat.products().filter((p) => !p.sepa && !p.manual), today).filter((p) => p.rotating);
    return { prices: out, promos, replacePromos: (p) => p.rotating && p.demo };
  },
};

export function sepaAdapter(files, opts) {
  return {
    id: 'sepa',
    name: `Archivo SEPA (${files.map((f) => f.name).join(', ')})`,
    async fetch() {
      const res = await importSepa(files, { ...opts, knownProducts: new Map(Cat.products().map((p) => [p.id, p])) });
      if (!res.stores.length) throw new Error('No se encontraron sucursales dentro del radio elegido en el archivo');
      if (!res.prices.length) throw new Error('El archivo no tiene precios para las sucursales del radio');
      return { ...res, replacePromos: (p) => p.sepa && res.stores.some((s) => s.id === p.storeId) };
    },
  };
}

function validate(batch) {
  // paso 5: normalización e integridad (E-2 si el lote llega corrupto)
  const ok = [];
  let bad = 0;
  for (const p of batch.prices) {
    if (!p.storeId || !p.productId || !(p.price > 0) || p.price > 50_000_000 || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) bad++;
    else ok.push({ ...p, price: Math.round(p.price * 100) / 100 });
  }
  if (!Array.isArray(batch.prices)) throw Object.assign(new Error('Cambio de esquema: el lote no trae la lista de precios'), { quarantine: true });
  if (batch.prices.length && bad / batch.prices.length > 0.3) throw Object.assign(new Error(`Lote corrupto: ${bad} de ${batch.prices.length} registros inválidos`), { quarantine: true });
  return { ok, bad };
}

async function withRetry(fn, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e.noRetry) break;
      await new Promise((r) => setTimeout(r, 400 * 2 ** i)); // espera creciente
    }
  }
  throw last;
}

/** Ejecuta la sincronización (pasos 2 a 8) recorriendo las fuentes habilitadas una por una. actor: 'Planificador de tareas' | 'Administrador'. */
export async function runSync(adapters, actor, onProgress = () => {}) {
  const t0 = performance.now();
  const results = [];
  const stale = new Set((await Cat.meta.get('staleSources')) || []);
  const quarantine = (await Cat.meta.get('quarantine')) || [];
  // paso 2: configuración de las fuentes habilitadas
  for (const [i, a] of adapters.entries()) {
    onProgress(`Consultando ${a.name}…`, i / adapters.length);
    let batch;
    try {
      // pasos 3–4: solicitar catálogo, precios y promociones publicadas desde la última sincronización
      batch = await withRetry(() => a.fetch(onProgress), a.id === 'sepa' ? 1 : 3); // E-1.1: reintentos con espera creciente
    } catch (e) {
      stale.add(a.name); // E-1.1: la fuente queda desactualizada sin modificar los datos vigentes
      results.push({ ts: Date.now(), source: a.name, actor, ok: false, error: `La fuente no responde: ${e.message}` });
      continue; // paso 7
    }
    try {
      const { ok, bad } = validate(batch); // paso 5
      // paso 6: nuevas versiones de precio sin sobrescribir las anteriores; catálogo, promociones y caché
      if (batch.chains?.length) await Cat.addChains(batch.chains);
      if (batch.stores?.length) await Cat.addStores(batch.stores);
      if (batch.products?.length) await Cat.addProducts(batch.products);
      const changed = await Cat.bulkRecordPrices(ok, (p) => onProgress('Guardando nuevas versiones de precios…', (i + 0.5 + p * 0.5) / adapters.length));
      if (batch.promos) await Cat.replacePromos(batch.replacePromos || (() => false), batch.promos);
      stale.delete(a.name);
      results.push({ ts: Date.now(), source: a.name, actor, ok: true, prices: ok.length, invalid: bad, changed: changed.length, stores: batch.stores?.length || 0, products: batch.products?.length || 0 }); // paso 7
    } catch (e) {
      // E-2.1: lote corrupto o con cambio de esquema → cuarentena, sin modificar los datos vigentes
      quarantine.unshift({ ts: Date.now(), source: a.name, error: e.message, records: batch?.prices?.length || 0 });
      stale.add(a.name);
      results.push({ ts: Date.now(), source: a.name, actor, ok: false, error: `${e.message} (lote en cuarentena)` });
    }
  }
  // paso 8: métricas de la ejecución
  const elapsed = Math.round(performance.now() - t0);
  results.forEach((r) => (r.elapsedMs = elapsed));
  const log = (await Cat.meta.get('syncLog')) || [];
  await Cat.meta.set('syncLog', [...results, ...log].slice(0, 50));
  await Cat.meta.set('staleSources', [...stale]);
  await Cat.meta.set('quarantine', quarantine.slice(0, 20));
  if (results.some((r) => r.ok)) await Cat.meta.set('lastSync', dayKey());
  return results; // paso 9: el Administrador recibe el resultado
}

export async function autoSyncIfDue() {
  const last = await Cat.meta.get('lastSync');
  if (last === dayKey()) return null;
  return runSync([DemoAdapter], 'Planificador de tareas');
}
