// CU-05 Gestionar Perfil de Compra (RF-08, RF-10, RF-11, RF-12, RF-13). Todas las secciones son opcionales y privadas.
// 1 abre «Mi perfil» · 2 secciones con resumen · 3 elige una · 4 elementos de la sección · 5 agrega, modifica o quita
// 6 guardar · 7 validar (E-1) · 8 guardar los cambios · 9 confirmación · A-1 sección «Colaboración».
import { HELP } from '../ui/help.js';
import { h, icon, clear } from '../ui/dom.js';
import { pageHeader, card, toast, segmented, field, steps, chip, modal } from '../ui/components.js';
import * as UD from '../core/userdata.js';
import * as Auth from '../core/auth.js';
import { session, isAdmin, collabLevel, COLLAB_NAMES, POINT_RULES } from '../app/session.js';
import { setLeaveGuard } from '../app/nav.js';
import * as Cat from '../data/catalog.js';
import * as L from '../app/listsvc.js';
import { PAYMENT_ISSUERS } from '../data/demo-seed.js';
import * as PR from '../core/promos.js';
import { DAYS, DAYS_SHORT, TIERS, tierName } from '../core/engine.js';
import { EXCLUSION_TYPES, exclusionFilter, exclusionKey } from '../core/exclusions.js';

const REASONS = ['Precios altos', 'Mala atención', 'Faltantes frecuentes', 'Reputación baja', 'Difícil acceso', 'Promociones poco claras', 'Calidad', 'Preferencia personal', 'Otro'];
const TYPE_LABEL = { billetera: 'Billetera virtual', banco: 'Banco', tarjeta: 'Tarjeta', efectivo: 'Efectivo' };
const SECTIONS = [
  { id: 'pagos', label: 'Medios de pago y programas de socios', icon: 'card' },
  { id: 'disponibilidad', label: 'Disponibilidad', icon: 'calendar' },
  { id: 'exclusiones', label: 'Exclusiones', icon: 'ban' },
  { id: 'gamas', label: 'Gamas de calidad', icon: 'star' },
  { id: 'colaboracion', label: 'Colaboración', icon: 'mic' },
];
const LEGACY_SECTION = { dias: 'disponibilidad', excluidos: 'exclusiones' };
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const mediumText = (p) => `${p.issuer}${p.kind ? ` · ${PR.KINDS[p.kind]}` : ''}${p.network ? ` ${p.network}` : ''}`;
const daysText = (arr) => (arr?.length ? [1, 2, 3, 4, 5, 6, 0].filter((d) => arr.includes(d)).map((d) => DAYS_SHORT[d]).join(', ') : null);

export async function render({ query }) {
  const root = h('div', { class: 'page' }, pageHeader('Mi perfil', { subtitle: 'Opcional y privado: se usa para afinar las búsquedas', help: HELP.profile }));
  const stage = h('div');
  root.append(stage, steps('CU-05 · pasos 1–9 · A-1 · E-1'));
  const show = (...els) => {
    clear(stage).append(...els);
    window.scrollTo(0, 0);
  };

  // Paso 2: secciones del perfil con un resumen de cada una
  const sections = (confirmation = null) => {
    setLeaveGuard(null);
    const pr = UD.get('profile');
    const ex = pr.excluded || [];
    const summary = {
      pagos: `${pr.payments.length} medio(s) de pago · ${(pr.memberships || []).length} programa(s) de socios`,
      disponibilidad: [daysText(pr.availability.buy) ? `Comprar: ${daysText(pr.availability.buy)}` : 'Sin días para comprar', collabLevel() && daysText(pr.availability.verify) ? `Relevar: ${daysText(pr.availability.verify)}` : null].filter(Boolean).join(' · '),
      exclusiones: ex.length ? EXCLUSION_TYPES.map(([k, l]) => [l, ex.filter((e) => e.kind === k).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l.toLowerCase()}`).join(' · ') : 'Nada excluido',
      gamas: `${Object.keys(pr.tiers || {}).length} marca(s) calificada(s)`,
      colaboracion: isAdmin() ? 'Administrador' : COLLAB_NAMES[collabLevel()],
    };
    show(
      confirmation ? h('div', { class: 'banner good', role: 'status' }, icon('check'), h('div', {}, h('strong', {}, 'Perfil actualizado'), h('span', {}, confirmation))) : null,
      confirmation ? steps('CU-05 · paso 9') : null,
      card(
        h('h2', { class: 'h3' }, 'Secciones de tu perfil'),
        h('ul', { class: 'section-list' }, SECTIONS.map((s) => h('li', {}, h('button', { class: 'section-item', onclick: () => open(s.id) }, icon(s.icon, { size: 22 }), h('span', {}, h('strong', {}, s.label), h('small', {}, summary[s.id])), icon('chevron', { size: 18 }))))),
        steps('CU-05 · paso 2')
      )
    );
  };

  // Paso 3: elige una sección (A-1 si es «Colaboración»)
  const open = (id) => (id === 'colaboracion' ? collaboration() : edit(id));

  // Pasos 4 a 8 para las secciones con elementos
  const edit = (id) => {
    const pr = UD.get('profile');
    const draft = {
      payments: structuredClone(pr.payments),
      memberships: [...(pr.memberships || [])],
      availability: structuredClone({ buy: pr.availability.buy || [], verify: pr.availability.verify || [], slots: pr.availability.slots || {} }),
      excluded: structuredClone(pr.excluded || []),
      tiers: { ...(pr.tiers || {}) },
    };
    const initial = JSON.stringify(draft);
    const dirty = () => JSON.stringify(draft) !== initial;
    const sec = SECTIONS.find((s) => s.id === id);
    const errBox = h('div', { role: 'alert' });
    const unsaved = h('span', { class: 'unsaved', hidden: true }, '● Cambios sin guardar');
    const touch = () => (unsaved.hidden = !dirty());
    const content = id === 'pagos' ? paymentsEditor(draft, touch) : id === 'disponibilidad' ? availabilityEditor(draft, touch) : id === 'exclusiones' ? exclusionsEditor(draft, touch) : tiersEditor(draft, touch);
    // Paso 6: guardar → 7 validar → 8 guardar los cambios → 9 confirmación
    const save = async () => {
      clear(errBox);
      const errors = validate(id, draft);
      if (errors.length) {
        // E-1: el Comprador visualiza los errores y vuelve al paso 5
        errBox.append(h('div', { class: 'banner bad' }, icon('alert'), h('div', {}, h('strong', {}, 'Revisá los datos'), h('ul', { class: 'bullets' }, errors.map((e) => h('li', {}, e))))), steps('CU-05 · E-1'));
        return false;
      }
      await UD.update('profile', (p) => {
        if (id === 'pagos') Object.assign(p, { payments: draft.payments, memberships: draft.memberships });
        if (id === 'disponibilidad') p.availability = draft.availability;
        if (id === 'exclusiones') p.excluded = draft.excluded;
        if (id === 'gamas') p.tiers = draft.tiers;
      });
      setLeaveGuard(null);
      sections(`Se guardó la sección «${sec.label}».`);
      return true;
    };
    setLeaveGuard({ dirty, name: `la sección «${sec.label}»`, save });
    show(
      card(
        h('div', { class: 'row space' }, h('h2', { class: 'h3' }, sec.label), unsaved),
        content,
        errBox,
        h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => (dirty() ? confirmLeave(save) : sections()) }, 'Volver'), h('button', { class: 'btn btn-primary btn-lg', onclick: save }, icon('check'), 'Guardar')),
        steps('CU-05 · pasos 4–8')
      )
    );
  };

  const confirmLeave = (save) =>
    modal({
      title: 'Cambios sin guardar',
      content: h('p', {}, 'Si volvés sin guardar, los cambios de esta sección se pierden.'),
      actions: [
        { label: 'Seguir editando', value: null },
        { label: 'Descartar', onClick: (close) => (close(), sections()) },
        { label: 'Guardar', kind: 'primary', onClick: (close) => (close(), save()) },
      ],
    });

  // A-1: sección «Colaboración»
  const collaboration = () => {
    const level = collabLevel();
    const admin = isAdmin();
    const toLevel = level === 0 ? 1 : 0;
    const chk = h('input', { type: 'checkbox' });
    const conditions =
      level === 0
        ? h(
            'div',
            {},
            h('p', {}, 'Como Colaborador nivel 1 vas a poder aportar datos de mercado:'),
            h('ul', { class: 'bullets' }, h('li', {}, 'Canales: voz o texto y foto de carteles estando dentro de la sucursal (geocerca de 150 m validada con la ubicación del dispositivo, que no se guarda), y tickets de tus compras.'), h('li', {}, `Puntos según reglas públicas: ${POINT_RULES.reporte} por producto o promoción aportados desde la sucursal (+${POINT_RULES.reporteConIncidencia} si registra una incidencia) y ${POINT_RULES.ticketPorLinea} por línea de ticket (máx. ${POINT_RULES.ticketMaximo}), con topes diarios; los precios fuera de rango confirmados no suman.`), h('li', {}, 'Uso de los aportes: se publican con tu identificador seudónimo, se aplican en las búsquedas de todos los usuarios, alimentan la reputación de los comercios y el Administrador puede dar de baja los erróneos (descontando sus puntos).'), h('li', {}, 'El nivel 2 (carga manual del catálogo) sólo lo asigna el Administrador.')),
            h('label', { class: 'check' }, chk, h('span', {}, 'Acepto colaborar como Colaborador nivel 1'))
          )
        : h('div', {}, h('p', {}, `Si dejás de colaborar volvés a ser Comprador: perdés el nivel ${level === 2 ? '2 (y el 1)' : '1'} y ya no vas a poder aportar datos.${level === 2 ? ' El nivel 2 sólo puede volver a asignarlo el Administrador.' : ''}`), h('label', { class: 'check' }, chk, h('span', {}, 'Confirmo que quiero dejar de colaborar')));
    show(
      card(
        h('h2', { class: 'h3' }, 'Colaboración'),
        h('p', {}, h('strong', {}, 'Nivel actual: '), admin ? 'Administrador' : COLLAB_NAMES[level]), // A-1.1
        admin
          ? h('p', { class: 'muted' }, 'El nivel del Administrador no se modifica desde el perfil.')
          : h(
              'div',
              { class: 'stack' },
              conditions,
              h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => sections() }, 'Volver'), h('button', { class: level === 0 ? 'btn btn-primary btn-lg' : 'btn btn-danger', onclick: async () => {
                if (!chk.checked) return toast('Marcá la casilla para confirmar el cambio', 'info'); // A-1.2
                session.account.collab = await Auth.setCollab(session.account.id, toLevel, session.account.displayName); // A-1.3
                await UD.update('profile', (p) => {
                  p.verifier = toLevel ? { enabled: true, consentAt: Date.now() } : { enabled: false, consentAt: null };
                  if (!toLevel) p.availability.verify = [];
                });
                sections(toLevel ? 'Ahora sos Colaborador nivel 1: ya podés aportar datos desde «Aportar datos».' : 'Volviste a ser Comprador.'); // paso 9
              } }, level === 0 ? 'Asumir el nivel 1' : 'Dejar de colaborar'))
            ),
        admin ? h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => sections() }, 'Volver')) : null,
        steps('CU-05 · A-1.1–A-1.3')
      )
    );
  };

  const s = LEGACY_SECTION[query.get('s')] || query.get('s');
  if (SECTIONS.some((x) => x.id === s)) open(s);
  else sections(); // paso 1
  return root;
}

// ---------- Paso 7: validación según las reglas de la sección ----------
function validate(id, d) {
  const e = [];
  if (id === 'pagos') {
    const seen = new Set();
    for (const p of d.payments) {
      if (!PAYMENT_ISSUERS[p.issuer]) e.push(`«${p.issuer}» no es un emisor de la lista`);
      if (p.network && (p.kind === 'billetera' || p.kind === 'efectivo' || PAYMENT_ISSUERS[p.issuer] === 'billetera')) e.push(`${mediumText(p)}: la red sólo corresponde a tarjetas`);
      const k = `${p.issuer}|${p.kind || ''}|${p.network || ''}`;
      if (seen.has(k)) e.push(`${mediumText(p)} está repetido`);
      seen.add(k);
    }
    const ms = d.memberships.map((m) => m.toLowerCase());
    if (new Set(ms).size !== ms.length) e.push('Hay programas de socios repetidos');
    if (d.memberships.some((m) => m.trim().length < 3)) e.push('El nombre de cada programa de socios debe tener al menos 3 caracteres');
  }
  if (id === 'disponibilidad') {
    for (const [k, s] of Object.entries(d.availability.slots || {})) if (s?.from && s?.to && s.from >= s.to) e.push(`Franja de «${k === 'buy' ? 'comprar' : 'relevar comercios'}»: «desde» debe ser anterior a «hasta»`);
  }
  if (id === 'exclusiones') {
    const keys = d.excluded.map(exclusionKey);
    if (new Set(keys).size !== keys.length) e.push('Hay elementos excluidos repetidos');
    const f = exclusionFilter(d.excluded);
    if (!Cat.stores().some((s) => !f.storeExcluded(s))) e.push('Al menos un comercio debe quedar habilitado');
  }
  if (id === 'gamas') {
    for (const [pid, t] of Object.entries(d.tiers)) if (!TIERS.some((x) => x.id === t)) e.push(`Gama inválida para ${Cat.product(pid)?.name || pid}`);
  }
  return e;
}

// ---------- Paso 4–5: medios de pago (emisor, tipo y red; nunca números) y programas de socios ----------
function paymentsEditor(d, touch) {
  const listEl = h('ul', { class: 'chips wrap' });
  const memEl = h('ul', { class: 'chips wrap' });
  const draw = () => {
    clear(listEl);
    if (!d.payments.length) listEl.append(h('li', { class: 'muted' }, 'Sin medios de pago (el efectivo siempre se considera disponible).'));
    for (const p of d.payments) listEl.append(h('li', {}, h('span', { class: 'chip chip-on' }, mediumText(p), h('button', { class: 'chip-x', 'aria-label': `Quitar ${mediumText(p)}`, onclick: () => ((d.payments = d.payments.filter((x) => x !== p)), draw(), touch()) }, '×'))));
    clear(memEl);
    if (!d.memberships.length) memEl.append(h('li', { class: 'muted' }, 'Sin programas de socios.'));
    for (const m of d.memberships) memEl.append(h('li', {}, h('span', { class: 'chip chip-on' }, m, h('button', { class: 'chip-x', 'aria-label': `Quitar ${m}`, onclick: () => ((d.memberships = d.memberships.filter((x) => x !== m)), draw(), touch()) }, '×'))));
  };
  draw();
  const sel = h('select', { class: 'input', 'aria-label': 'Emisor', onchange: () => {
    const t = PAYMENT_ISSUERS[sel.value];
    kind.value = t === 'billetera' ? 'billetera' : t === 'efectivo' ? 'efectivo' : kind.value === 'billetera' || kind.value === 'efectivo' ? '' : kind.value;
  } }, h('option', { value: '' }, 'Emisor…'), Object.entries(PAYMENT_ISSUERS).map(([name, type]) => h('option', { value: name }, `${name} (${TYPE_LABEL[type]})`)));
  const kind = h('select', { class: 'input', 'aria-label': 'Tipo de medio' }, h('option', { value: '' }, 'Tipo (sin especificar)'), Object.entries(PR.KINDS).map(([k, v]) => h('option', { value: k }, v)));
  const net = h('select', { class: 'input', 'aria-label': 'Red de la tarjeta' }, h('option', { value: '' }, 'Red (sin especificar)'), PR.NETWORKS.map((n) => h('option', { value: n }, n)));
  const known = [...new Set(Cat.promos().map((p) => p.membership).filter(Boolean))].sort();
  const memIn = h('input', { class: 'input', list: 'ms-memberships', maxlength: 60, placeholder: 'Programa de socios (ej.: Club Coto)', 'aria-label': 'Programa de socios' });
  return h(
    'div',
    { class: 'stack' },
    h('h3', { class: 'h4' }, 'Medios de pago'),
    h('p', { class: 'muted small' }, 'Sólo el emisor, el tipo y la red (por ejemplo «Galicia · Tarjeta de crédito Visa»); nunca números de tarjeta, de cuenta ni claves. Sin tipo o red, el medio es compatible con cualquier promoción de ese emisor.'),
    listEl,
    h('div', { class: 'grid3' }, sel, kind, net),
    h('div', { class: 'row end' }, h('button', { class: 'btn btn-secondary', onclick: () => {
      if (!sel.value) return toast('Elegí un emisor de la lista', 'info');
      d.payments.push({ type: PAYMENT_ISSUERS[sel.value], issuer: sel.value, kind: kind.value || null, network: net.value || null });
      sel.value = kind.value = net.value = '';
      draw();
      touch();
    } }, icon('plus', { size: 18 }), 'Agregar medio')),
    h('h3', { class: 'h4' }, 'Programas de socios'),
    h('p', { class: 'muted small' }, 'Algunas promociones son sólo para socios de un programa de fidelidad del comercio o del banco.'),
    memEl,
    h('datalist', { id: 'ms-memberships' }, known.map((k) => h('option', { value: k }))),
    h('div', { class: 'row' }, memIn, h('button', { class: 'btn btn-secondary', onclick: () => {
      const v = memIn.value.trim();
      if (!v) return toast('Escribí el nombre del programa', 'info');
      d.memberships.push(v);
      memIn.value = '';
      draw();
      touch();
    } }, icon('plus', { size: 18 }), 'Agregar programa'))
  );
}

// ---------- Paso 4–5: disponibilidad (comprar y, si colabora, relevar comercios) ----------
function availabilityEditor(d, touch) {
  const av = d.availability;
  av.slots = av.slots || {};
  const row = (key, label, hint) => {
    const chips = h('div', { class: 'chips' });
    const drawChips = () => {
      clear(chips);
      [1, 2, 3, 4, 5, 6, 0].forEach((x) => chips.append(chip(DAYS_SHORT[x], { active: av[key].includes(x), title: DAYS[x], onClick: () => ((av[key] = av[key].includes(x) ? av[key].filter((y) => y !== x) : [...av[key], x].sort()), drawChips(), touch()) })));
    };
    drawChips();
    const from = h('input', { type: 'time', class: 'input', value: av.slots[key]?.from || '', 'aria-label': `${label}: desde`, onchange: (e) => ((av.slots[key] = { ...(av.slots[key] || {}), from: e.target.value }), touch()) });
    const to = h('input', { type: 'time', class: 'input', value: av.slots[key]?.to || '', 'aria-label': `${label}: hasta`, onchange: (e) => ((av.slots[key] = { ...(av.slots[key] || {}), to: e.target.value }), touch()) });
    return h('fieldset', { class: 'fieldset' }, h('legend', {}, label), hint ? h('small', { class: 'hint' }, hint) : null, chips, h('div', { class: 'grid2' }, field('Desde (opcional)', from), field('Hasta (opcional)', to)));
  };
  return h('div', { class: 'stack' }, row('buy', 'Días para comprar', 'La búsqueda con «Mis días» usa estos días.'), collabLevel() ? row('verify', 'Días para relevar comercios', 'Como Colaborador, cuándo podés aportar datos desde las sucursales.') : h('p', { class: 'muted small' }, 'Si colaborás (sección «Colaboración»), también podés indicar los días para relevar comercios.'));
}

// ---------- Paso 4–5: exclusiones (cadenas, sucursales, marcas y productos) con resumen agrupado ----------
function exclusionsEditor(d, touch) {
  const q = h('input', { class: 'input', type: 'search', placeholder: 'Buscar cadena, sucursal, marca o producto', 'aria-label': 'Buscar qué excluir' });
  const res = h('ul', { class: 'pick-list compact' });
  const summary = h('div');
  const has = (e) => d.excluded.some((x) => exclusionKey(x) === exclusionKey(e));
  const brands = () => {
    const m = new Map();
    for (const p of Cat.products()) if (p.brand && p.brand !== 'Sin marca') m.set(p.brand, (m.get(p.brand) || new Set()).add(p.category));
    return m;
  };
  const add = (e) => {
    const reason = h('select', { class: 'input' }, h('option', { value: '' }, 'Sin motivo'), REASONS.map((r) => h('option', { value: r }, r)));
    modal({
      title: `Excluir ${e.name}`,
      content: h('div', {}, h('p', {}, 'No se tendrá en cuenta en las búsquedas ni en las propuestas hasta que lo reincorpores.'), field('Motivo (opcional)', reason)),
      actions: [
        { label: 'Cancelar', value: null },
        { label: 'Excluir', kind: 'danger', onClick: (close) => {
          d.excluded.push({ ...e, reason: reason.value || null, at: Date.now() });
          close();
          q.value = '';
          clear(res);
          drawSummary();
          touch();
        } },
      ],
    });
  };
  const item = (e, ic, title, sub) => h('li', {}, h('button', { class: 'pick-item', disabled: has(e), onclick: () => add(e) }, icon(ic, { size: 18 }), h('span', {}, h('strong', {}, title), h('small', {}, has(e) ? 'ya excluido' : sub))));
  q.addEventListener('input', () => {
    clear(res);
    const n = norm(q.value.trim());
    if (n.length < 2) return;
    for (const c of Cat.chains().filter((c) => norm(c.name).includes(n)).slice(0, 4)) res.append(item({ kind: 'chain', id: c.id, name: `Cadena ${c.name}` }, 'store', `Toda la cadena ${c.name}`, 'excluir la cadena completa'));
    for (const s of Cat.stores().filter((s) => norm(`${s.name} ${s.barrio} ${s.address}`).includes(n)).slice(0, 6)) res.append(item({ kind: 'store', id: s.id, name: s.name }, 'pin', s.name, `sucursal · ${s.address}`));
    for (const [b, cats] of [...brands()].filter(([b]) => norm(b).includes(n)).slice(0, 4)) {
      res.append(item({ kind: 'brand', brand: b, name: `Marca ${b}` }, 'ban', `Toda la marca ${b}`, 'excluir la marca completa'));
      for (const c of [...cats].sort()) res.append(item({ kind: 'brandCategory', brand: b, category: c, name: `${b} en ${c}` }, 'layers', `${b} · sólo ${c}`, 'excluir los productos de la marca en esta categoría'));
    }
    for (const p of Cat.products().filter((p) => norm(p.name).includes(n)).slice(0, 8)) res.append(item({ kind: 'product', id: p.id, name: p.name }, 'ban', p.name, 'excluir este producto de la marca'));
    if (!res.children.length) res.append(h('li', { class: 'muted pad' }, 'Sin resultados.'));
  });
  const drawSummary = () => {
    clear(summary).append(h('h3', { class: 'h4' }, `Resumen de lo excluido (${d.excluded.length})`));
    if (!d.excluded.length) return summary.append(h('p', { class: 'muted' }, 'No excluiste nada.'));
    for (const [k, label] of EXCLUSION_TYPES) {
      const group = d.excluded.filter((e) => e.kind === k);
      if (!group.length) continue;
      summary.append(h('div', { class: 'excl-group' }, h('strong', {}, `${label} (${group.length})`), h('ul', { class: 'cards' }, group.map((e) => h('li', { class: 'row space ex-row' }, h('span', {}, e.name, h('small', { class: 'block muted' }, e.reason || 'Sin motivo')), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => ((d.excluded = d.excluded.filter((x) => x !== e)), drawSummary(), touch()) }, icon('undo', { size: 16 }), 'Reincorporar'))))));
    }
  };
  drawSummary();
  return h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Excluí cadenas, sucursales, marcas completas, los productos de una marca en una categoría o productos puntuales. Es una decisión personal y no afecta a otros usuarios.'), q, res, summary);
}

// ---------- Paso 4–5: gamas personales de calidad ----------
function tiersEditor(d, touch) {
  const inLists = new Set(L.activeLists().flatMap((l) => L.currentItems(l).map((i) => i.generic)));
  let filter = 'listas';
  const q = h('input', { class: 'input', type: 'search', placeholder: 'Filtrar productos' });
  const box = h('div');
  const draw = () => {
    clear(box);
    const n = norm(q.value);
    const gens = Cat.generics()
      .filter((g) => g.count > 1)
      .filter((g) => (filter === 'listas' ? inLists.has(g.key) : true))
      .filter((g) => !n || norm(g.name).includes(n))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (!gens.length) box.append(h('p', { class: 'muted' }, filter === 'listas' ? 'Tus listas no tienen productos con varias marcas. Probá con «Todos».' : 'Sin resultados.'));
    for (const g of gens.slice(0, 60))
      box.append(
        h(
          'details',
          { class: 'tier-group' },
          h('summary', {}, `${g.name} ${g.presentation}`, h('small', { class: 'muted' }, ` · ${Cat.productsByGeneric(g.key).filter((p) => d.tiers[p.id]).length}/${g.count} calificadas`)),
          h(
            'ul',
            {},
            Cat.productsByGeneric(g.key).map((p) => {
              const sel = h('select', { class: 'input', 'aria-label': `Gama de ${p.brand}` }, h('option', { value: '' }, 'Sin gama'), TIERS.map((t) => h('option', { value: t.id, selected: d.tiers[p.id] === t.id }, t.name)));
              sel.addEventListener('change', () => {
                if (sel.value) d.tiers[p.id] = sel.value;
                else delete d.tiers[p.id];
                touch();
              });
              return h('li', { class: 'row space' }, h('span', {}, p.brand), sel);
            })
          )
        )
      );
  };
  q.addEventListener('input', draw);
  draw();
  return h(
    'div',
    { class: 'stack' },
    h('p', { class: 'muted small' }, 'Calificá cada marca con tu propio criterio (una sola gama por producto y marca). Son privadas y se usan en el «modo experto» de la optimización de marcas.'),
    h('div', { class: 'tier-legend' }, TIERS.map((t) => h('span', { class: `tier tier-${t.id}` }, t.name))),
    segmented('tierfilter', [
      { value: 'listas', label: 'De mis listas' },
      { value: 'todos', label: 'Todos' },
    ], filter, (v) => ((filter = v), draw())),
    q,
    box
  );
}
export { tierName };
