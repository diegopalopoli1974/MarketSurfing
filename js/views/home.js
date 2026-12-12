import { HELP } from '../ui/help.js';
import { h, icon } from '../ui/dom.js';
import { card, pageHeader } from '../ui/components.js';
import * as UD from '../core/userdata.js';
import * as Cat from '../data/catalog.js';
import { session, isAdmin, collabLevel } from '../app/session.js';

export async function render() {
  const lists = UD.get('lists').filter((l) => !l.deleted);
  const profile = UD.get('profile');
  const lastSync = await Cat.meta.get('lastSync');
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';

  const tile = (href, ic, title, sub, tip) => h('a', { class: 'tile', href, 'data-tip': tip || null }, h('span', { class: 'tile-icon' }, icon(ic, { size: 26 })), h('span', { class: 'tile-text' }, h('strong', {}, title), h('small', {}, sub)));

  return h(
    'div',
    { class: 'page' },
    pageHeader('Inicio', { help: HELP.home }),
    h('header', { class: 'hero' }, h('p', { class: 'hero-kicker' }, `${greet}, ${session.account.displayName}`), h('h1', {}, '¿Dónde y cuándo conviene comprar?'), h('a', { class: 'btn btn-primary btn-lg', href: '#/buscar', 'data-tip': 'Calcula en qué comercio y qué día te conviene comprar una de tus listas' }, icon('wave'), 'Buscar la mejor ola')),
    h(
      'div',
      { class: 'tiles' },
      tile('#/listas', 'list', 'Mis listas', `${lists.length} lista(s)`, 'Creá y editá tus listas de compras; cada cambio queda guardado como versión'),
      tile('#/precios', 'search', 'Precios por producto', 'Dónde hay y a cuánto', 'Elegí un producto y mirá qué comercios lo tienen, a qué precio y con qué promoción'),
      tile('#/promociones', 'card', 'Promociones', 'Bancos, billeteras y comercios', 'Promociones vigentes de medios de pago y de los comercios, y cuáles podés usar'),
      tile('#/reportes', 'chart', 'Reportes', 'Índices e indicadores', 'Índices por marca, sucursal o cadena, indicadores de la zona y tus compras'),
      tile('#/perfil', 'user', 'Mi perfil', `${profile.payments.length} medio(s) de pago`, 'Medios de pago, disponibilidad, exclusiones, gamas y colaboración'),
      collabLevel() >= 1 ? tile('#/aportar', 'mic', 'Aportar datos', `${session.account.points || 0} punto(s)`, 'Voz o texto, foto de cartel, ticket de compra' + (collabLevel() >= 2 ? ' o carga manual' : '')) : null,
      isAdmin() ? tile('#/administracion', 'shield', 'Administración', 'Cuentas y aportes', 'Niveles de colaboración y moderación de aportes') : null,
      isAdmin() ? tile('#/sync', 'sync', 'Sincronizar', `Última: ${lastSync || '—'}`, 'Ejecución manual de la sincronización de fuentes') : null
    ),
    !lists.length
      ? card(h('h2', {}, 'Primer paso'), h('p', {}, 'Armá tu primera lista de compras. Después la app calcula en qué comercio y qué día te conviene comprarla.'), h('a', { class: 'btn btn-secondary', href: '#/listas?nueva=1' }, icon('plus'), 'Crear lista'))
      : null,
    card(
      h('h2', {}, 'Cómo funciona la ola'),
      h(
        'ol',
        { class: 'how' },
        h('li', {}, 'Elegís una lista, tu ubicación y qué día o días evaluar.'),
        h('li', {}, 'La app aplica las promociones de los comercios (por cantidad, por día, para socios) y las de tus medios de pago, con sus topes.'),
        h('li', {}, 'Ves el mapa de verde (más barato) a rojo (más caro) y elegís comercio o día.')
      )
    )
  );
}
