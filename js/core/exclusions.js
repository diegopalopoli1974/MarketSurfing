// RF-12: exclusiones del perfil (CU-05). Se respetan en todas las búsquedas y propuestas (CU-01 a CU-04):
// con «cualquier marca» nunca se elige una marca excluida.
export const EXCLUSION_TYPES = [
  ['chain', 'Cadenas'],
  ['store', 'Sucursales'],
  ['brand', 'Marcas completas'],
  ['brandCategory', 'Productos de una marca en una categoría'],
  ['product', 'Productos de una marca'],
];

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Devuelve los conjuntos de exclusión y un predicado para productos. */
export function exclusionFilter(excluded = []) {
  const chains = new Set(excluded.filter((e) => e.kind === 'chain').map((e) => e.id));
  const stores = new Set(excluded.filter((e) => e.kind === 'store').map((e) => e.id));
  const brands = new Set(excluded.filter((e) => e.kind === 'brand').map((e) => norm(e.brand)));
  const brandCats = new Set(excluded.filter((e) => e.kind === 'brandCategory').map((e) => `${norm(e.brand)}|${e.category}`));
  const products = new Set(excluded.filter((e) => e.kind === 'product').map((e) => e.id));
  const productExcluded = (p) => !!p && (products.has(p.id) || (norm(p.brand) !== 'sin marca' && (brands.has(norm(p.brand)) || brandCats.has(`${norm(p.brand)}|${p.category}`))));
  const storeExcluded = (s) => !!s && (chains.has(s.chainId) || stores.has(s.id));
  return { chains, stores, productExcluded, storeExcluded, any: excluded.length > 0 };
}

/** Clave única de una exclusión (para no repetir elementos). */
export const exclusionKey = (e) => (e.kind === 'brand' ? `brand|${norm(e.brand)}` : e.kind === 'brandCategory' ? `bc|${norm(e.brand)}|${e.category}` : `${e.kind}|${e.id}`);
