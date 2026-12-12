// SF-01 Obtener Ubicación (subflujo común de CU-02, CU-03 y CU-08): GPS (pasos 1–3) o dirección ingresada (A-1),
// con validación (paso 3) y «ubicación no válida» (E-1). La ubicación no se almacena (RNF-03).
import { h, icon, clear } from './dom.js';
import { segmented, toast, steps } from './components.js';
import * as Geo from '../core/geo.js';
import { session } from '../app/session.js';

const MAX_ACCURACY_M = 3000;

export function locationControl({ name = 'loc', allowManual = true, label = 'Ubicación' } = {}) {
  let mode = session.location?.source === 'manual' ? 'manual' : 'gps';
  let manual = session.location?.source === 'manual' ? session.location : null;
  const box = h('div', { class: 'loc-manual' });
  const chosen = h('p', { class: 'loc-chosen' });

  const renderManual = () => {
    clear(box);
    if (mode !== 'manual') return;
    const input = h('input', { class: 'input', type: 'search', placeholder: 'Barrio, localidad o «calle altura, localidad»', enterkeyhint: 'search', 'aria-label': 'Ubicación manual' });
    const list = h('ul', { class: 'pick-list compact' });
    const show = (items) => {
      clear(list);
      for (const p of items)
        list.append(
          h('li', {}, h('button', { type: 'button', class: 'pick-item', onclick: () => {
            manual = { lat: p.lat, lng: p.lng, label: p.name, source: 'manual' };
            session.location = manual;
            chosen.textContent = `Elegida: ${p.name}`;
            clear(list);
            input.value = '';
          } }, icon('pin', { size: 18 }), h('span', {}, p.name)))
        );
    };
    const searchOnline = async () => {
      const q = input.value.trim();
      if (q.length < 4) return toast('Escribí la dirección: calle, altura y localidad', 'info');
      clear(list).append(h('li', { class: 'muted pad' }, 'Buscando en internet…'));
      try {
        show(await Geo.searchAddressOnline(q)); // A-1.2–A-1.3: ubicaciones candidatas del Servicio de Geocodificación
      } catch (e) {
        clear(list).append(h('li', { class: 'form-error pad' }, `Ubicación no válida: ${e.message}`)); // E-1.1
      }
    };
    input.addEventListener('input', () => {
      const res = Geo.searchPlacesOffline(input.value);
      show(res);
      if (input.value.trim().length >= 4)
        list.append(h('li', {}, h('button', { type: 'button', class: 'pick-item', onclick: searchOnline, 'data-tip': 'Busca la dirección exacta (calle y altura) en el servicio oficial Georef y en OpenStreetMap. Requiere conexión.' }, icon('search', { size: 18 }), h('span', {}, h('strong', {}, `Buscar «${input.value.trim()}» en internet`), h('small', {}, 'Calle y altura, por ejemplo: Bouchard 2855, Caseros')))));
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchOnline();
      }
    });
    const online = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: searchOnline, 'data-tip': 'Busca la dirección exacta (calle y altura) en internet' }, icon('search', { size: 16 }), 'Buscar dirección exacta (en línea)');
    box.append(h('div', { class: 'row' }, input), online, list);
    show(Geo.searchPlacesOffline(''));
  };

  const update = () => {
    chosen.textContent = mode === 'gps' ? 'Se usará el GPS al buscar. Las coordenadas no se guardan.' : manual ? `Elegida: ${manual.label}` : 'Elegí un lugar de la lista.';
    renderManual();
  };

  const el = h(
    'fieldset',
    { class: 'fieldset' },
    h('legend', {}, label),
    allowManual
      ? segmented(name, [
          { value: 'gps', label: 'GPS ahora', icon: 'gps' },
          { value: 'manual', label: 'Dirección', icon: 'pin' },
        ], mode, (v) => ((mode = v), update()))
      : null,
    chosen,
    box,
    steps('SF-01')
  );
  update();

  return {
    el,
    get mode() {
      return mode;
    },
    /** SF-01: devuelve la ubicación elegida o lanza Error «ubicación no válida» (E-1). */
    async resolve() {
      if (mode === 'manual') {
        if (!manual) throw new Error('Ubicación no válida: elegí una de las ubicaciones candidatas.'); // A-1.4
        return manual;
      }
      const p = await Geo.gpsPosition(); // pasos 1–2
      // paso 3: validación (sin señal o precisión insuficiente → E-1)
      if (!(p.accuracy <= MAX_ACCURACY_M)) throw new Error(`Ubicación no válida: la precisión del GPS es insuficiente (±${Math.round(p.accuracy)} m). Probá de nuevo o ingresá una dirección.`);
      session.location = p; // sólo en memoria
      return p;
    },
  };
}

