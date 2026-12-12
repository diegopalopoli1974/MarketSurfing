// CU-10 Administrar Colaboración (Administrador): secciones «Cuentas y niveles» (flujo principal) y «Aportes» (A-1).
import { h, icon, clear } from '../ui/dom.js';
import { pageHeader, card, empty, toast, steps, field, segmented, modal, setBusy } from '../ui/components.js';
import { HELP } from '../ui/help.js';
import * as Auth from '../core/auth.js';
import * as Cat from '../data/catalog.js';
import { money } from '../core/engine.js';
import { session, isAdmin, COLLAB_NAMES } from '../app/session.js';

const CONTRADICTION_HOURS = 48;
const CONTRADICTION_DIFF = 0.15;
const REASONS = ['Precio erróneo', 'Promoción inexistente o mal cargada', 'Producto o sucursal equivocados', 'Aporte duplicado', 'Contenido inapropiado', 'Otro'];

export async function render({ query }) {
  if (!isAdmin()) return h('div', { class: 'page' }, pageHeader('Administración', { help: HELP.admin }), empty('lock', 'Sólo para el Administrador', 'Esta sección la usa el Administrador para asignar niveles y moderar aportes.'), steps('CU-10 · precondición'));
  let section = query.get('s') === 'aportes' ? 'aportes' : 'cuentas';
  const body = h('div');
  const draw = async () => clear(body).append(section === 'cuentas' ? await accountsSection(draw) : await aportesSection(draw));
  // Paso 1: abre «Administración» y elige la sección
  const seg = segmented('admsec', [
    { value: 'cuentas', label: 'Cuentas y niveles', icon: 'user', tip: 'Asignar el nivel de colaboración de cada cuenta' },
    { value: 'aportes', label: 'Aportes', icon: 'list', tip: 'Consultar los aportes recientes y los dudosos, y dar de baja los erróneos' },
  ], section, (v) => ((section = v), draw()));
  await draw();
  return h('div', { class: 'page' }, pageHeader('Administración', { subtitle: 'Niveles de colaboración y moderación de aportes', help: HELP.admin }), card(seg), body, steps('CU-10 · pasos 1–5 · A-1 · E-1'));
}

// ---------- Pasos 2–5 y E-1 ----------
async function accountsSection(redraw) {
  const accounts = await Auth.listAccounts();
  const aps = await Cat.aportes();
  const count = (id) => aps.filter((a) => a.accountId === id && a.status === 'vigente').length;
  const others = accounts.filter((a) => a.id !== session.account.id);
  const wrap = card(h('h2', { class: 'h3' }, 'Cuentas y niveles'), h('p', { class: 'muted small' }, 'Nivel 1: aportes desde la sucursal y tickets (también lo obtiene cada usuario por consentimiento en su perfil). Nivel 2: además, carga manual del catálogo (sólo lo asigna el Administrador).'));
  if (!others.length) wrap.append(h('p', { class: 'notice' }, icon('info'), 'No hay otras cuentas registradas en este dispositivo.'));
  // Paso 2: cuentas con su nivel, sus puntos y su cantidad de aportes
  wrap.append(
    h(
      'ul',
      { class: 'log' },
      accounts.map((a) => {
        const current = a.role === 'admin' ? 'admin' : String(a.collab || 0);
        const sel = h('select', { class: 'input', 'aria-label': `Nivel de ${a.displayName}` }, a.role === 'admin' ? h('option', { value: 'admin', selected: true }, 'Administrador') : null, COLLAB_NAMES.map((n, i) => h('option', { value: String(i), selected: current === String(i) }, n)));
        // Paso 3: elige la cuenta y el nuevo nivel
        sel.addEventListener('change', async () => {
          // Paso 4: valida que no sea la cuenta del propio Administrador (E-1)
          if (a.id === session.account.id || a.role === 'admin') {
            sel.value = current;
            toast('Tu nivel de Administrador no puede modificarse', 'error', 5000); // E-1.1
            return;
          }
          await Auth.setCollab(a.id, Number(sel.value), session.account.displayName);
          toast(`Nivel registrado: ${a.displayName} ahora es ${COLLAB_NAMES[Number(sel.value)]}`, 'ok'); // paso 5
          redraw();
        });
        return h(
          'li',
          { class: 'row space' },
          h('span', {}, h('strong', {}, a.displayName), h('br'), h('small', { class: 'muted' }, `@${a.username} · ${a.points || 0} punto(s) · ${count(a.id)} aporte(s)${a.collabAt ? ` · nivel asignado ${new Date(a.collabAt).toLocaleDateString('es-AR')}${a.collabBy ? ` por ${a.collabBy}` : ''}` : ''}`)),
          sel
        );
      })
    )
  );
  return wrap;
}

// ---------- A-1: aportes recientes y dudosos ----------
async function aportesSection(redraw) {
  const all = await Cat.aportes();
  const unconfirmed = new Set((await Cat.unconfirmedIncidents()).map((i) => i.id));
  const flags = (a) => {
    const f = [];
    if (a.outOfRange) f.push('precio fuera de rango confirmado');
    if ((a.incidentIds || []).some((id) => unconfirmed.has(id))) f.push('incidencia sin corroborar');
    const contra = all.some((b) => b.id !== a.id && b.status === 'vigente' && b.accountId !== a.accountId && Math.abs(b.ts - a.ts) < CONTRADICTION_HOURS * 3600000 && (b.prices || []).some((pb) => (a.prices || []).some((pa) => pa.storeId === pb.storeId && pa.productId === pb.productId && Math.abs(pa.price - pb.price) / Math.max(pa.price, pb.price) > CONTRADICTION_DIFF)));
    if (contra) f.push('contradicho por otro usuario');
    return f;
  };
  const vigentes = all.filter((a) => a.status === 'vigente');
  const dudosos = vigentes.filter((a) => flags(a).length);
  const recientes = vigentes.slice(0, 50);
  const bajas = all.filter((a) => a.status === 'baja').slice(0, 20);
  const row = (a) => {
    const f = flags(a);
    const st = a.storeId ? Cat.store(a.storeId) : null;
    return h(
      'li',
      { class: 'row space' },
      h('span', {}, h('strong', {}, `${a.what}${st ? ` · ${st.name}` : ''}`), f.map((x) => h('span', { class: 'badge-bad' }, ` ${x} `)), h('br'), h('span', { class: 'small' }, a.summary || ''), h('br'), h('small', { class: 'muted' }, `${a.author} · ${new Date(a.ts).toLocaleString('es-AR')} · ${a.points || 0} punto(s)`)),
      a.status === 'vigente' ? h('button', { class: 'btn btn-ghost btn-sm', 'data-tip': 'Dar de baja el aporte indicando el motivo (A-1.2)', onclick: () => removeFlow(a, redraw) }, icon('trash', { size: 16 }), 'Dar de baja') : h('small', { class: 'muted' }, `Baja: ${a.removedReason}`)
    );
  };
  return h(
    'div',
    {},
    card(h('h2', { class: 'h3' }, `Aportes dudosos (${dudosos.length})`), h('p', { class: 'muted small' }, 'Precios fuera de rango confirmados, aportes contradichos por otros usuarios dentro de las 48 h e incidencias sin corroborar.'), dudosos.length ? h('ul', { class: 'log' }, dudosos.map(row)) : h('p', { class: 'muted' }, 'No hay aportes dudosos.')),
    card(h('h2', { class: 'h3' }, 'Aportes recientes'), recientes.length ? h('ul', { class: 'log' }, recientes.map(row)) : h('p', { class: 'muted' }, 'Todavía no hay aportes.')),
    bajas.length ? card(h('h2', { class: 'h3' }, 'Aportes dados de baja'), h('p', { class: 'muted small' }, 'Su registro se conserva en el histórico.'), h('ul', { class: 'log' }, bajas.map(row))) : null,
    steps('CU-10 · A-1.1')
  );
}

// A-1.2 a A-1.4
function removeFlow(a, redraw) {
  const reason = h('select', { class: 'input' }, REASONS.map((r) => h('option', { value: r }, r)));
  const detail = h('input', { class: 'input', maxlength: 120, placeholder: 'Detalle (opcional)' });
  let m;
  const ok = h('button', { class: 'btn btn-primary', onclick: async () => {
    setBusy(ok, true, 'Dando de baja…');
    const motivo = detail.value.trim() ? `${reason.value}: ${detail.value.trim()}` : reason.value;
    try {
      const done = await Cat.removeAporte(a.id, motivo, session.account.displayName); // A-1.3
      if (done.points) await Auth.addAccountPoints(done.accountId, -done.points);
      m.close();
      toast(`Aporte dado de baja${done.points ? ` y ${done.points} punto(s) descontados` : ''}. Ya no se usa en las búsquedas.`, 'ok', 5000); // A-1.4
      redraw();
    } catch (e) {
      setBusy(ok, false);
      toast(e.message, 'error');
    }
  } }, 'Dar de baja');
  m = modal({
    title: 'Dar de baja el aporte',
    content: h('div', { class: 'stack' }, h('p', {}, `${a.what} de ${a.author}: ${a.summary || ''}`), a.prices?.length ? h('p', { class: 'muted small' }, `Se restituye el precio anterior de ${a.prices.length} producto(s)${a.prices[0].prev ? ` (por ejemplo, ${money(a.prices[0].prev.price)})` : ''}.`) : null, field('Motivo', reason), detail, h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Cancelar'), ok), steps('CU-10 · A-1.2–A-1.4')),
  });
}
