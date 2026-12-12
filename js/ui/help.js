// Ayuda contextual: textos por pantalla y tooltips al pasar el mouse (o al enfocar con teclado).

export const HELP = {
  home: {
    title: 'Inicio',
    text: 'Es el punto de partida. Desde acá buscás la mejor compra para una lista, consultás los precios de un producto y accedés a cada función.',
    tips: ['«Buscar la mejor ola» calcula en qué comercio, qué día y con qué medio de pago conviene comprar una lista.', '«Precios por producto» muestra qué comercios tienen un producto y a cuánto.', '«Promociones» muestra el calendario de descuentos de bancos y billeteras y las ofertas de los comercios.', 'El menú «Más» tiene el perfil, «Aportar datos» (Colaboradores), la administración y la seguridad de la cuenta.'],
  },
  lists: {
    title: 'Mis listas (CU-01)',
    text: 'Guardá los productos que comprás habitualmente con su cantidad. Cada guardado crea una versión con fecha y motivo (creación, edición, cambio de marca o restauración); desde el historial podés restaurar una versión anterior como versión nueva.',
    tips: ['El selector de marca de cada producto muestra las marcas equivalentes con precio registrado (sin las que excluiste en tu perfil) y «Cualquier marca»: en cada comercio se toma la equivalente más barata.', 'Debajo de cada producto se ve en cuántos comercios tiene precio registrado; tocalo para ver dónde hay y a cuánto.', 'Mientras editás, la barra «Cambios sin guardar» te avisa; si intentás salir, la app ofrece guardar, descartar o seguir editando.', 'Eliminar una lista conserva su historial de versiones.'],
  },
  prices: {
    title: 'Precios por producto (CU-02)',
    text: 'Elegí un producto (una marca o «cualquier marca») y mirá los comercios con precio registrado, ordenados del más barato al más caro según el precio de hoy de una unidad con la mejor promoción que te aplica. Podés buscar en un radio (por GPS o dirección) o en todos los comercios.',
    tips: ['Se muestran el precio de lista y el de hoy, las promociones que alcanzan al producto, la fecha y la fuente del precio.', 'Fuente «✓ ticket»: precio pagado en una compra real; «aporte en sucursal»: aportado por un Colaborador desde el local.', '«!» indica un faltante reportado en los últimos días.', 'No se muestran los comercios ni las marcas que excluiste en tu perfil.'],
  },
  search: {
    title: 'Buscar la mejor compra (CU-03)',
    text: 'Calcula, para la lista elegida, cuánto pagarías en cada comercio del radio aplicando las promociones de los comercios y la mejor de tus medios de pago. Evaluá un día (hoy u otro), tus días o toda la semana.',
    tips: ['Un día: mapa de verde (más barato) a rojo (más caro) y listado de comercios ordenado por ahorro.', 'Varios días: comparación por días con la mejor combinación resaltada; en pantallas grandes es una tabla comercio × día y en el celular, pestañas por día.', 'Un «!» significa que a ese comercio le falta un producto y su total no se compara; podés recalcular sin los faltantes.', '«Repartir la compra»: hasta 3 comercios, distancia máxima y costo por km; se minimiza total + km del recorrido × costo por km.', 'Desde el detalle podés «Ahorrar más cambiando marcas» (CU-04) y confirmar la opción para ver cómo llegar.'],
  },
  profile: {
    title: 'Mi perfil (CU-05)',
    text: 'Secciones opcionales y privadas (cifradas en este dispositivo) que afinan las búsquedas. Elegí una sección, hacé tus cambios y guardala.',
    tips: ['Medios de pago y programas de socios: emisor, tipo y red, nunca números.', 'Disponibilidad: días y franjas para comprar («Mis días» en la búsqueda) y, si colaborás, para relevar comercios.', 'Exclusiones: cadenas, sucursales, marcas completas, productos de una marca en una categoría o productos puntuales, con un motivo opcional y un resumen agrupado por tipo.', 'Gamas: Excelencia, Superior, Clásica o Esencial, para el «modo experto».', 'Colaboración: asumí el nivel 1 para aportar datos o dejá de colaborar.'],
  },
  aportar: {
    title: 'Aportar datos (CU-06)',
    text: 'Para Colaboradores. Elegí la sucursal y el canal: voz o texto, foto de cartel, ticket de compra o carga manual (nivel 2 y Administrador). La app arma un borrador que revisás y confirmás antes de registrarlo.',
    tips: ['Voz, texto y cartel requieren estar dentro de la geocerca de 150 m de la sucursal (ubicación del dispositivo, asistida por Wi-Fi; no se guarda). El ticket no la requiere.', 'Podés aportar varios productos, promociones de bancos o billeteras (días, %, tope y vigencia) y problemas de la sucursal en un mismo aporte.', 'Los precios fuera del rango plausible (40 % a 250 % del de referencia) se confirman o corrigen; si los confirmás, el aporte no suma puntos.', 'Las promociones toman la vigencia informada o valen 7 días. Las diferencias con lo publicado y los faltantes en oferta afectan la reputación del comercio.', 'El ticket valida CUIT, coherencia, antigüedad (30 días) y duplicados, y queda en tu historial personal.'],
  },
  promos: {
    title: 'Promociones (CU-07)',
    text: 'Las promociones vigentes con su detalle completo: las de medios de pago (emisor, tipo y red, %, días, tope y su período, compra mínima, modalidad) y las de los comercios (producto o categoría, mecánica, cantidad mínima, máximo de unidades, días, vigencia, socios y condiciones).',
    tips: ['El calendario cadena × día muestra qué banco o billetera conviene cada día en cada cadena; resaltadas, las que podés usar.', 'Cada promoción indica si la podés usar con tu perfil y, si no, por qué.', 'En la búsqueda (CU-03) se aplican automáticamente las que corresponden.'],
  },
  reports: {
    title: 'Reportes (CU-08)',
    text: 'Índices de precios e indicadores agregados y anónimos de la zona elegida, y tus propias estadísticas de compra.',
    tips: ['Por marca: índice = precio promedio del mes ÷ precio promedio del mes base × 100. Ranking de menor suba.', 'Sucursal o cadena: costo de la canasta (general o una de tus listas) del mes ÷ costo del mes base × 100.', 'Indicadores de la zona: variación de precios por rubro y mapa de promociones y precios diferenciados.', 'Mis compras: gasto, promociones aprovechadas y beneficio de cada medio de pago, según tus tickets.'],
  },
  sync: {
    title: 'Sincronizar fuentes (CU-09)',
    text: 'Sólo para el Administrador. El Planificador de tareas sincroniza una vez por día; acá podés ejecutarla en forma manual por fuente: la de demostración o el archivo oficial de Precios Claros (SEPA).',
    tips: ['Cada fuente se procesa por separado: si no responde se reintenta con espera creciente y, si sigue sin responder, queda desactualizada.', 'Un lote corrupto o con cambio de esquema queda en cuarentena sin modificar los datos vigentes.', 'Los precios nuevos se agregan como versiones; nunca se sobrescriben los anteriores.'],
  },
  admin: {
    title: 'Administración (CU-10)',
    text: 'Sólo para el Administrador. «Cuentas y niveles» asigna el nivel de colaboración de cada cuenta; «Aportes» permite consultar los aportes recientes y los dudosos y dar de baja los erróneos.',
    tips: ['El nivel 1 también lo obtiene cada usuario por consentimiento en su perfil; el nivel 2 sólo lo asigna el Administrador.', 'Dudosos: precios fuera de rango confirmados, aportes contradichos por otros usuarios dentro de 48 h e incidencias sin corroborar.', 'Al dar de baja un aporte deja de usarse en las búsquedas, se descuentan sus puntos y su registro se conserva en el histórico.'],
  },
  settings: {
    title: 'Seguridad y cuenta',
    text: 'Contraseña, ingreso con biometría, código de recuperación, preferencias de pantalla, copia de seguridad cifrada y eliminación de la cuenta.',
    tips: ['Si olvidás la contraseña, sólo el código de recuperación permite recuperar los datos.', 'Tras cinco intentos fallidos seguidos, el ingreso se bloquea 15 minutos.'],
  },
};

// ---------- Tooltips ----------
let tipEl = null;
let current = null;

function show(target) {
  const text = target.getAttribute('data-tip');
  if (!text) return;
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'tooltip';
    tipEl.setAttribute('role', 'tooltip');
    tipEl.id = 'ms-tooltip';
    document.body.append(tipEl);
  }
  current = target;
  tipEl.textContent = text;
  tipEl.hidden = false;
  target.setAttribute('aria-describedby', 'ms-tooltip');
  const r = target.getBoundingClientRect();
  const t = tipEl.getBoundingClientRect();
  let top = r.top - t.height - 8;
  if (top < 8) top = r.bottom + 8;
  let left = r.left + r.width / 2 - t.width / 2;
  left = Math.max(8, Math.min(window.innerWidth - t.width - 8, left));
  tipEl.style.top = `${Math.round(top)}px`;
  tipEl.style.left = `${Math.round(left)}px`;
}

function hide() {
  if (tipEl) tipEl.hidden = true;
  current?.removeAttribute('aria-describedby');
  current = null;
}

export function initTooltips() {
  let timer;
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const t = e.target.closest?.('[data-tip]');
    if (!t || t === current) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(t), 350);
  });
  document.addEventListener('pointerout', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t && !t.contains(e.relatedTarget)) {
      clearTimeout(timer);
      hide();
    }
  });
  document.addEventListener('focusin', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t && t.matches(':focus-visible')) show(t);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
}
