// Punto de entrada: arranque, enrutador por hash, shell con navegación y bloqueo.
import { h, clear, icon } from './ui/dom.js';
import { toast } from './ui/components.js';
import * as Cat from './data/catalog.js';
import * as UD from './core/userdata.js';
import { session, onLock, applyPrefs, isAdmin, collabLevel } from './app/session.js';
import { renderLogin } from './views/login.js';
import { autoSyncIfDue } from './app/sync.js';
import { initTooltips } from './ui/help.js';
import { leaveGuard, setLeaveGuard } from './app/nav.js';

const app = document.getElementById('app');

const routes = {
  '': () => import('./views/home.js'),
  listas: () => import('./views/lists.js'), // CU-01
  precios: () => import('./views/prices.js'), // CU-02
  buscar: () => import('./views/search.js'), // CU-03 (extendido por CU-04)
  perfil: () => import('./views/profile.js'), // CU-05
  aportar: () => import('./views/aportar.js'), // CU-06
  promociones: () => import('./views/promos.js'), // CU-07
  reportes: () => import('./views/reports.js'), // CU-08
  sync: () => import('./views/sync.js'), // CU-09
  administracion: () => import('./views/admin.js'), // CU-10
  ajustes: () => import('./views/settings.js'), // seguridad de la cuenta (SF-02)
};
// rutas de versiones anteriores
const LEGACY = { gondola: 'aportar', ticket: 'aportar?canal=ticket', catalogo: 'aportar?canal=manual', 'gestionar-promociones': 'aportar?canal=manual' };

const NAV = [
  { r: '', label: 'Inicio', icon: 'home', tip: 'Pantalla principal' },
  { r: 'listas', label: 'Listas', icon: 'list', tip: 'Tus listas de compras' },
  { r: 'buscar', label: 'Buscar', icon: 'wave', tip: 'Dónde, cuándo y con qué medio de pago conviene comprar una lista' },
  { r: 'reportes', label: 'Reportes', icon: 'chart', tip: 'Índices de precios, indicadores de la zona y tus estadísticas de compra' },
  { r: 'mas', label: 'Más', icon: 'layers', tip: 'Precios por producto, promociones, perfil, aportes y administración' },
];

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return { route: parts[0] || '', params: parts.slice(1), query: new URLSearchParams(query) };
}

let mainEl, navEl;
let renderToken = 0;

function buildShell() {
  clear(app);
  mainEl = h('main', { id: 'main', class: 'main', tabindex: '-1' });
  navEl = h('nav', { class: 'bottom-nav', 'aria-label': 'Navegación principal' });
  const demoBadge = h('div', { class: 'demo-banner', role: 'note' }, icon('info', { size: 16 }), 'Precios de demostración: simulados con fines académicos');
  app.append(h('a', { class: 'skip', href: '#main' }, 'Saltar al contenido'), demoBadge, mainEl, navEl);
  renderNav();
}

function renderNav() {
  clear(navEl);
  const { route } = parseHash();
  for (const n of NAV) {
    const isMore = n.r === 'mas';
    const active = isMore ? !['', 'listas', 'buscar', 'reportes'].includes(route) : route === n.r;
    const el = isMore
      ? h('button', { class: ['nav-item', active && 'active'], onclick: openMore, 'aria-haspopup': 'dialog', 'data-tip': n.tip }, icon(n.icon), h('span', {}, n.label))
      : h('a', { class: ['nav-item', active && 'active'], href: `#/${n.r}`, 'aria-current': active ? 'page' : null, 'data-tip': n.tip }, icon(n.icon), h('span', {}, n.label));
    navEl.append(el);
  }
}

function openMore() {
  const items = [
    { href: '#/precios', icon: 'search', label: 'Precios por producto', sub: 'Qué comercios tienen un producto y a cuánto' },
    { href: '#/promociones', icon: 'card', label: 'Promociones', sub: 'Bancos, billeteras y ofertas de los comercios' },
    { href: '#/perfil', icon: 'user', label: 'Mi perfil', sub: 'Medios de pago, disponibilidad, exclusiones, gamas y colaboración' },
    !collabLevel() ? { href: '#/perfil?s=colaboracion', icon: 'mic', label: 'Sumarme como Colaborador', sub: 'Para aportar precios, promociones y tickets' } : null,
    collabLevel() >= 1 ? { href: '#/aportar', icon: 'mic', label: 'Aportar datos', sub: collabLevel() >= 2 ? 'Voz o texto, cartel, ticket o carga manual' : 'Voz o texto, foto de cartel o ticket de compra' } : null,
    isAdmin() ? { href: '#/administracion', icon: 'shield', label: 'Administración', sub: 'Cuentas y niveles · Aportes' } : null,
    isAdmin() ? { href: '#/sync', icon: 'sync', label: 'Sincronizar fuentes', sub: 'Ejecución manual de la sincronización' } : null,
    { href: '#/ajustes', icon: 'lock', label: 'Seguridad y cuenta', sub: 'Contraseña, biometría y copia de seguridad' },
  ].filter(Boolean);
  const sheet = h('dialog', { class: 'sheet', 'aria-label': 'Más opciones' });
  const close = () => {
    sheet.close();
    sheet.remove();
  };
  sheet.append(
    h('div', { class: 'sheet-grip' }),
    h(
      'ul',
      { class: 'menu' },
      items.map((i) => h('li', {}, h('a', { href: i.href, onclick: close }, icon(i.icon), h('span', {}, h('strong', {}, i.label), h('small', {}, i.sub)), icon('chevron', { size: 18 })))),
      h('li', {}, h('button', { class: 'menu-lock', onclick: () => (close(), import('./app/session.js').then((m) => m.lock('manual'))) }, icon('lock'), h('span', {}, h('strong', {}, 'Bloquear'), h('small', {}, session.account?.displayName || '')), ''))
    )
  );
  sheet.addEventListener('click', (e) => e.target === sheet && close());
  sheet.addEventListener('cancel', close);
  document.body.append(sheet);
  sheet.showModal();
}

let currentHash = location.hash;
let bouncing = false;

/** Si la vista tiene cambios sin guardar, pregunta antes de salir (CU-01 A-4). */
async function guardedRoute() {
  if (bouncing) {
    bouncing = false;
    return;
  }
  const g = leaveGuard();
  if (g && location.hash !== currentHash) {
    const target = location.hash;
    bouncing = true;
    location.hash = currentHash; // vuelve a la vista con los cambios
    const { modal } = await import('./ui/components.js');
    modal({
      title: 'Cambios sin guardar',
      content: h('p', {}, `Hiciste cambios en ${g.name} que todavía no guardaste. Si salís sin guardar, se pierden.`),
      actions: [
        { label: 'Seguir editando', value: null },
        { label: 'Salir sin guardar', onClick: (close) => (close(), setLeaveGuard(null), (location.hash = target)) },
        { label: 'Guardar y salir', kind: 'primary', onClick: async (close) => {
          close();
          if (await g.save()) {
            setLeaveGuard(null);
            location.hash = target;
          }
        } },
      ],
    });
    return;
  }
  setLeaveGuard(null);
  currentHash = location.hash;
  await route();
}

async function route() {
  if (!session.account) return;
  currentHash = location.hash;
  const token = ++renderToken;
  const { route: r, params, query } = parseHash();
  if (LEGACY[r]) {
    location.replace(`#/${LEGACY[r]}`);
    return;
  }
  const loader = routes[r] || routes[''];
  renderNav();
  try {
    const mod = await loader();
    const view = await mod.render({ params, query, rerender: route });
    if (token !== renderToken) return;
    clear(mainEl).append(view);
    mainEl.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (e) {
    if (!UD.active()) return; // se bloqueó mientras cargaba
    console.error(e);
    clear(mainEl).append(h('div', { class: 'card error' }, h('h2', {}, 'Ocurrió un error'), h('p', {}, e.message || String(e))));
  }
}

async function enterApp() {
  buildShell();
  if (!location.hash) location.hash = '#/';
  document.body.classList.add('in-app');
  await route();
  // tareas en segundo plano tras el ingreso
  // CU-09: el Planificador de tareas sincroniza una vez por día; el Administrador recibe el resultado (paso 9)
  autoSyncIfDue()
    .then((res) => {
      if (!res || !isAdmin()) return;
      const bad = res.filter((r) => !r.ok);
      if (bad.length) bad.forEach((r) => toast(`Sincronización automática: ${r.source} quedó desactualizada. ${r.error}`, 'error', 8000));
      else toast(`Sincronización automática completada: ${res.reduce((a, r) => a + (r.changed || 0), 0)} precio(s) actualizados`, 'info', 4000);
    })
    .catch(() => {});
}

onLock((reason) => {
  const msg = reason === 'inactividad' ? 'Sesión bloqueada por inactividad' : reason === 'segundo plano' ? 'Sesión bloqueada al volver a la app' : null;
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  showLogin();
  if (msg) toast(msg, 'info');
});

function showLogin() {
  document.body.classList.remove('in-app');
  applyPrefs();
  clear(app).append(renderLogin({ onSuccess: enterApp }));
}

window.addEventListener('hashchange', guardedRoute);

initTooltips();

async function boot() {
  const splash = h('div', { class: 'splash' }, h('img', { src: 'icons/icon.svg', alt: '', width: 72, height: 72 }), h('h1', {}, 'MarketSurfing'), h('p', { class: 'muted', id: 'boot-msg' }, 'Iniciando…'), h('div', { class: 'progress' }, h('div', { class: 'progress-bar', id: 'boot-bar' })));
  clear(app).append(splash);
  if (!window.isSecureContext) toast('La app necesita HTTPS para cifrar datos y usar el GPS.', 'error', 8000);
  if (!window.crypto?.subtle || !window.indexedDB) {
    clear(app).append(h('div', { class: 'card error' }, h('h2', {}, 'Navegador no compatible'), h('p', {}, 'Se necesita un navegador actualizado con WebCrypto e IndexedDB.')));
    return;
  }
  try {
    await Cat.init((msg, p) => {
      document.getElementById('boot-msg').textContent = msg;
      document.getElementById('boot-bar').style.width = `${Math.round(p * 100)}%`;
    });
  } catch (e) {
    clear(app).append(h('div', { class: 'card error' }, h('h2', {}, 'No se pudo abrir la base local'), h('p', {}, e.message)));
    return;
  }
  navigator.storage?.persist?.().catch(() => {});
  showLogin();
}

if ('serviceWorker' in navigator && window.isSecureContext) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  // al publicarse una versión nueva se recarga la app completa, para no mezclar módulos de versiones distintas
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (leaveGuard()) toast('Hay una versión nueva de la app: se aplicará al recargar, después de guardar tus cambios.', 'info', 8000);
    else location.reload();
  });
}

boot();
