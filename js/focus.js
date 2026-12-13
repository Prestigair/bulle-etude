// Mode focus : tout ce qu'un site web peut faire pour te garder dans ta bulle.
//
// Ce qui marche ici (web) :
//  - plein écran (cache la barre du navigateur et la barre d'état sur Android) ;
//  - écran qui reste allumé (Wake Lock) ;
//  - détection quand tu quittes l'appli (onglet caché / autre appli) : on compte les sorties
//    et le temps passé dehors, et on te le montre en direct et dans le suivi ;
//  - avertissement si tu essaies de fermer la page en pleine séance ;
//  - notification de fin de période (si tu l'autorises).
//
// Ce qui devra attendre l'appli native (iOS : Screen Time / FamilyControls ; Android :
// accessibilité + « Ne pas déranger ») : bloquer d'autres applis, couper les notifications
// du téléphone, verrouiller le téléphone sur Bulle. Un site web n'a pas ces permissions.

let wakeLock = null;
let active = false;
let hiddenAt = null;
let handlers = { onLeave: null, onReturn: null };

export async function enter({ onLeave, onReturn } = {}) {
  active = true;
  handlers = { onLeave, onReturn };
  document.body.classList.add('focus-mode');
  await requestFullscreen();
  await requestWakeLock();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('beforeunload', onBeforeUnload);
}

export async function exit() {
  active = false;
  document.body.classList.remove('focus-mode');
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('beforeunload', onBeforeUnload);
  try { await wakeLock?.release(); } catch { /* */ }
  wakeLock = null;
  if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* */ } }
}

export function isActive() { return active; }

async function requestFullscreen() {
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
  } catch { /* iPhone : pas de plein écran pour une page, mais OK si l'appli est installée sur l'écran d'accueil */ }
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener?.('release', () => { wakeLock = null; });
    }
  } catch { /* refusé ou non supporté */ }
}

function onVisibility() {
  if (!active) return;
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    handlers.onLeave?.();
  } else if (hiddenAt) {
    const away = (Date.now() - hiddenAt) / 1000;
    hiddenAt = null;
    handlers.onReturn?.(away);
    if (!wakeLock) requestWakeLock(); // le verrou saute quand on quitte la page
  }
}

function onBeforeUnload(e) {
  if (!active) return;
  e.preventDefault();
  e.returnValue = '';
}

export function canFullscreen() { return !!document.documentElement.requestFullscreen; }
export function hasWakeLock() { return 'wakeLock' in navigator; }
export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export async function askNotifications() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') {
    try { return await Notification.requestPermission(); } catch { return 'denied'; }
  }
  return Notification.permission;
}

export async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: 'bulle-timer', renotify: true });
    else new Notification(title, { body, icon: 'icons/icon-192.png' });
  } catch { /* */ }
}
