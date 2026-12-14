// Point d'entrée : navigation entre les onglets et éléments globaux (mini-lecteur).
import * as store from './store.js';
import * as sounds from './sounds.js';
import * as session from './session.js';
import * as soundsView from './soundsview.js';
import * as coach from './coach.js';
import * as tracking from './tracking.js';
import * as settings from './settings.js';
import * as reminders from './reminders.js';
import { $, $$ } from './ui.js';

const routes = {
  seance: session,
  sons: soundsView,
  coach,
  suivi: tracking,
  reglages: settings,
};

let current = null;

function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'seance').split('/');
  let name = parts[0];
  // une séance en cours a priorité quand on ouvre l'appli
  if (!routes[name]) name = 'seance';
  const view = $('#view');
  current?.leave?.();
  current = routes[name];
  document.body.classList.toggle('on-seance', name === 'seance');
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));
  view.innerHTML = '';
  window.scrollTo(0, 0);
  current.render(view, parts.slice(1));
  updateMiniPlayer();
}

function updateMiniPlayer() {
  const st = sounds.state();
  const onSounds = location.hash.startsWith('#/sons');
  const inSession = !!store.get().activeSession && location.hash.startsWith('#/seance');
  const inChat = location.hash.startsWith('#/coach/chat');
  const show = st.sound && !onSounds && !inSession && !inChat;
  $('#mini-player').classList.toggle('hidden', !show);
  document.body.classList.toggle('has-mini', !!show);
  if (show) {
    $('#mini-player-name').textContent = `♫ ${st.sound.name}`;
    $('#mini-player-toggle').textContent = st.playing ? '⏸' : '▶';
  }
}

$('#mini-player-toggle').onclick = () => sounds.toggle();
$('#mini-player-name').onclick = () => { location.hash = '#/sons'; };
$('#btn-settings').onclick = () => { location.hash = '#/reglages'; };
sounds.onState(updateMiniPlayer);
window.addEventListener('hashchange', route);

// Au lancement : si une séance était en cours, on y retourne.
if (store.get().activeSession && !location.hash.startsWith('#/seance')) location.hash = '#/seance';
route();
store.askPersistence();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reminders.notifyIfDue(); });
reminders.notifyIfDue();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
