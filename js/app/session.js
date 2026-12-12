// Estado de la sesión, bloqueo automático y utilidades compartidas entre vistas.
import * as UD from '../core/userdata.js';
import { sha256Hex } from '../core/crypto.js';

export const session = { account: null, reporterId: null, location: null };
let lockHandler = () => {};
let lastActivity = Date.now();
let hiddenAt = null;
let timer = null;

export function onLock(fn) {
  lockHandler = fn;
}

export async function begin(sess) {
  session.account = sess.account;
  session.reporterId = (await sha256Hex(`reporter:${sess.account.id}`)).slice(0, 16); // identificador anónimo
  await UD.startSession(sess.account.id, sess.account.username, sess.key);
  // migración: el antiguo «Verificador» pasa a Colaborador nivel 1
  if (!session.account.collab && UD.get('profile').verifier?.enabled) {
    const { setCollab } = await import('../core/auth.js');
    session.account.collab = await setCollab(session.account.id, 1);
  }
  // migración: los puntos pasan del registro personal a la cuenta en la plataforma (sección 4.8)
  const act = UD.get('activity');
  if (act.points && !session.account.points && !act.pointsMigrated) {
    const { addAccountPoints } = await import('../core/auth.js');
    session.account.points = await addAccountPoints(session.account.id, act.points);
    await UD.update('activity', (a) => (a.pointsMigrated = true));
  }
  applyPrefs();
  lastActivity = Date.now();
  clearInterval(timer);
  timer = setInterval(checkIdle, 15_000);
}

export function lock(reason = 'manual') {
  clearInterval(timer);
  UD.endSession();
  session.account = null;
  session.location = null; // RNF-03: la ubicación no sobrevive a la sesión
  lockHandler(reason);
}

function checkIdle() {
  if (!session.account) return;
  const min = UD.get('profile')?.prefs?.autoLockMin ?? 5;
  if (Date.now() - lastActivity > min * 60_000) lock('inactividad');
}

['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((ev) => window.addEventListener(ev, () => (lastActivity = Date.now()), { passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (session.account && hiddenAt && Date.now() - hiddenAt > 60_000) lock('segundo plano');
});

export function applyPrefs() {
  const prefs = UD.active() ? UD.get('profile').prefs : { theme: 'auto', fontScale: 1 };
  const root = document.documentElement;
  if (prefs.theme === 'auto') root.removeAttribute('data-theme');
  else root.dataset.theme = prefs.theme;
  root.style.setProperty('--font-scale', String(prefs.fontScale || 1));
}

export const isAdmin = () => session.account?.role === 'admin';
/** Nivel efectivo de Colaborador (el Administrador tiene todas las capacidades). */
export const collabLevel = () => (isAdmin() ? 2 : session.account?.collab || 0);
export const COLLAB_NAMES = ['Comprador', 'Colaborador nivel 1', 'Colaborador nivel 2'];

// ---------- Puntos (RF-20, reglas públicas y determinísticas RNF-14) ----------
export const POINT_RULES = {
  reporte: 10,
  reporteConIncidencia: 5,
  ticketPorLinea: 2,
  ticketMaximo: 30,
  topeReportesDia: 20,
  topeTicketsDia: 3,
  mismaSucursalProductoHoras: 6,
  cargaManual: 5,
  topeCargasDia: 20,
};

/** Acredita puntos a la cuenta (plataforma) y deja el detalle en la actividad personal. */
export async function addPoints(amount, reason) {
  const { addAccountPoints } = await import('../core/auth.js');
  session.account.points = await addAccountPoints(session.account.id, amount);
  await UD.update('activity', (a) => {
    a.pointsLog.unshift({ ts: Date.now(), amount, reason });
    a.pointsLog = a.pointsLog.slice(0, 200);
  });
  return session.account.points;
}

/** Puntos actuales de la cuenta (los descuenta el Administrador si da de baja un aporte, CU-10). */
export async function currentPoints() {
  const { getAccount } = await import('../core/auth.js');
  const acc = await getAccount(session.account.id);
  session.account.points = acc?.points || 0;
  return session.account.points;
}
