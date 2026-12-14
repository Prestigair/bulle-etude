// Onglet « Séance » : créer une séance, la vivre (minuterie, pauses, exercices, tâches),
// puis la clôturer avec un bilan. L'état de la séance en cours est sauvegardé en continu :
// si tu fermes l'appli par erreur, tu la retrouves où tu l'avais laissée.
import * as store from './store.js';
import * as sounds from './sounds.js';
import * as focus from './focus.js';
import { esc, $, $$, setTitle, toast, modal, confirmBox, fmtClock, fmtDuration, daysUntil, chime } from './ui.js';
import { editExamModal } from './tracking.js';
import * as speech from './speech.js';
import { openCoachForSession, callCoachFromSession, writeCoachFromSession } from './coach.js';
import * as reminders from './reminders.js';

let tickTimer = null;
let viewEl = null;
let lastTick = 0;
let draft = null; // séance en préparation

const PRESETS = [
  { label: '25 / 5', work: 25, brk: 5 },
  { label: '45 / 10', work: 45, brk: 10 },
  { label: '50 / 10', work: 50, brk: 10 },
  { label: '90 / 15', work: 90, brk: 15 },
];

export function render(el) {
  viewEl = el;
  const s = store.get().activeSession;
  if (s) renderRunning();
  else renderSetup();
}

export function leave() {
  // on quitte l'onglet : la minuterie continue en arrière-plan grâce aux horodatages
  clearInterval(tickTimer); tickTimer = null;
}

// ======================================================================
// Préparation
// ======================================================================
function newDraft() {
  const st = store.settings();
  return {
    examId: store.get().exams.find((e) => !e.grade && (daysUntil(e.date) ?? 0) >= 0)?.id || '',
    title: '',
    tasks: [],
    exerciseGoal: '',
    sound: { type: 'none', id: '' },
    workMin: st.workMin, breakMin: st.breakMin, longBreakMin: st.longBreakMin, cycles: st.cycles,
    focusMode: true,
  };
}

function renderSetup() {
  setTitle('Séance');
  if (!draft) draft = newDraft();
  const d = store.get();
  const exams = d.exams.filter((e) => e.grade == null || e.grade === '');
  const allS = sounds.allSounds().filter((s) => !s.remote);
  const preset = PRESETS.find((p) => p.work === draft.workMin && p.brk === draft.breakMin);

  const soundOpts = `
          <option value="none:">🔇 Silence</option>
          ${d.playlists.length ? `<optgroup label="Mes listes">${d.playlists.map((p) => `<option value="playlist:${p.id}" ${draft.sound.type === 'playlist' && draft.sound.id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>` : ''}
          ${sounds.CATEGORIES.map((c) => {
            const items = allS.filter((s) => s.cat === c.id);
            return items.length ? `<optgroup label="${esc(c.name)}">${items.map((s) => `<option value="sound:${s.id}" ${draft.sound.type === 'sound' && draft.sound.id === s.id ? 'selected' : ''}>${s.emoji} ${esc(s.name)}</option>`).join('')}</optgroup>` : '';
          }).join('')}`;

  const nudge = reminders.nudge();
  viewEl.innerHTML = `
    ${nudge ? `<button class="nudge" id="f-nudge" data-exam="${nudge.exam.id}"><b>📚 ${esc(nudge.text)}</b><span>${esc(nudge.sub)} Touche pour étudier pour ça.</span></button>` : ''}
    <div class="orb-wrap">
      <div class="orb" id="f-orb">
        <svg class="orb-ring" viewBox="0 0 120 120" aria-hidden="true">
          <circle class="orb-track" cx="60" cy="60" r="57" fill="none" stroke-width="1.5"/>
          <circle class="orb-draw" cx="60" cy="60" r="57" fill="none" stroke-width="3" stroke-dasharray="358.1" stroke-dashoffset="358.1"/>
        </svg>
        <div class="orb-inner">
          <input id="f-title" class="orb-title" placeholder="Tu étudies quoi ?" value="${esc(draft.title)}" autocomplete="off">
          <label class="orb-pill"><span class="orb-k">Pour</span>
            <select id="f-exam" aria-label="Pour quel examen">
              <option value="">Aucun examen</option>
              ${exams.map((e) => `<option value="${e.id}" ${e.id === draft.examId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}
              <option value="__new">+ Nouvel examen…</option>
            </select></label>
          <label class="orb-pill"><span class="orb-k">Son</span>
            <select id="f-sound" aria-label="Son">${soundOpts}</select></label>
          <label class="orb-pill"><span class="orb-k">Rythme</span>
            <select id="f-preset" aria-label="Rythme">
              ${PRESETS.map((p, i) => `<option value="${i}" ${p === preset ? 'selected' : ''}>${p.label} min</option>`).join('')}
              ${preset ? '' : `<option selected value="custom">${draft.workMin} / ${draft.breakMin} min</option>`}
            </select></label>
          <p class="orb-total" id="f-total"></p>
        </div>
      </div>
      <button class="orb-start" id="f-start">Commencer</button>
    </div>

    <details class="more" ${draft.tasks.length ? 'open' : ''}>
      <summary>Plus d’options</summary>
      <label for="f-task">Tâches</label>
      <div id="f-tasks">${draft.tasks.map((t, i) => `
        <div class="task"><span class="task-text">${esc(t.text)}</span><button class="icon-btn" data-del="${i}" aria-label="Retirer">✕</button></div>`).join('')}
      </div>
      <div class="row"><input id="f-task" class="grow" placeholder="Ajouter une tâche"><button class="btn sm" id="f-add-task">+</button></div>
      <div class="grid2">
        <div><label for="f-goal">Objectif d’exercices</label><input id="f-goal" type="number" inputmode="numeric" min="0" placeholder="—" value="${esc(draft.exerciseGoal)}"></div>
        <div><label for="f-cycles">Nombre de blocs</label><input id="f-cycles" type="number" inputmode="numeric" min="1" max="12" value="${draft.cycles}"></div>
        <div><label for="f-work">Étude (min)</label><input id="f-work" type="number" inputmode="numeric" min="1" value="${draft.workMin}"></div>
        <div><label for="f-break">Pause (min)</label><input id="f-break" type="number" inputmode="numeric" min="1" value="${draft.breakMin}"></div>
      </div>
      <label class="row" style="color:var(--text);margin-top:14px"><input type="checkbox" id="f-focus" ${draft.focusMode ? 'checked' : ''}> Mode focus</label>
    </details>
  `;

  const syncDraft = () => {
    draft.title = $('#f-title').value;
    draft.exerciseGoal = $('#f-goal').value;
    const [type, id] = $('#f-sound').value.split(':');
    draft.sound = { type, id };
    draft.workMin = Math.max(1, +$('#f-work').value || 25);
    draft.breakMin = Math.max(1, +$('#f-break').value || 5);
    draft.cycles = Math.min(12, Math.max(1, +$('#f-cycles').value || 1));
    draft.focusMode = $('#f-focus').checked;
    const total = draft.workMin * draft.cycles + draft.breakMin * (draft.cycles - 1);
    $('#f-total').textContent = `${draft.cycles} bloc${draft.cycles > 1 ? 's' : ''} · ${fmtDuration(total * 60)}`;
  };
  syncDraft();
  $$('input, select', viewEl).forEach((i) => i.addEventListener('change', syncDraft));
  $$('#f-work, #f-break, #f-cycles', viewEl).forEach((i) => i.addEventListener('change', () => { syncDraft(); renderSetup(); }));
  $('#f-preset').onchange = (e) => {
    const p = PRESETS[+e.target.value]; if (!p) return;
    syncDraft(); draft.workMin = p.work; draft.breakMin = p.brk; renderSetup();
  };
  $('#f-exam').onchange = async (e) => {
    syncDraft();
    if (e.target.value === '__new') {
      const ex = await editExamModal();
      if (ex) draft.examId = ex.id;
      renderSetup();
    } else draft.examId = e.target.value;
  };
  $('#f-sound').addEventListener('change', () => {
    // petit aperçu de 4 secondes quand on choisit un son
    if (draft.sound.type === 'none') { sounds.stop(); return; }
    sounds.startChoice(draft.sound);
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => { if (!store.get().activeSession) sounds.stop(); }, 4000);
  });

  const addTask = () => {
    const v = $('#f-task').value.trim();
    if (!v) return;
    syncDraft();
    draft.tasks.push({ id: store.uid(), text: v, done: false });
    renderSetup();
    $('#f-task').focus();
  };
  $('#f-add-task').onclick = addTask;
  $('#f-task').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTask(); } });
  $$('[data-del]', viewEl).forEach((b) => b.onclick = () => { syncDraft(); draft.tasks.splice(+b.dataset.del, 1); renderSetup(); });
  $('#f-nudge')?.addEventListener('click', (e) => {
    syncDraft(); draft.examId = e.currentTarget.dataset.exam;
    if (!draft.title) draft.title = nudge.exam.name;
    renderSetup();
  });
  $('#f-start').onclick = () => {
    syncDraft(); clearTimeout(previewTimer);
    // petite animation : le contenu s'efface, l'anneau se dessine, puis le chrono part
    const orb = $('#f-orb');
    if (!orb || matchMedia('(prefers-reduced-motion: reduce)').matches) { startSession(); return; }
    $('#f-start').disabled = true;
    viewEl.classList.add('launching');
    if (navigator.vibrate) navigator.vibrate(20);
    setTimeout(() => { viewEl.classList.remove('launching'); startSession(); }, 950);
  };
}
let previewTimer = null;


// ======================================================================
// Démarrage
// ======================================================================
let justStarted = false;
async function startSession() {
  justStarted = true;
  const now = Date.now();
  const s = {
    id: store.uid(),
    examId: draft.examId || null,
    title: draft.title.trim() || 'Séance d’étude',
    createdAt: now,
    startedAt: now,
    endedAt: null,
    plan: { workMin: draft.workMin, breakMin: draft.breakMin, longBreakMin: store.settings().longBreakMin, cycles: draft.cycles },
    sound: draft.sound,
    tasks: draft.tasks.map((t) => ({ ...t })),
    exerciseGoal: +draft.exerciseGoal || 0,
    exercisesDone: 0,
    exerciseLog: [],
    phase: 'work', cycle: 1,
    phaseEndsAt: now + draft.workMin * 60000,
    pausedAt: null,
    workSec: 0, breakSec: 0, pauseSec: 0, pauseCount: 0,
    leaves: 0, awaySec: 0,
    notes: [],
    topicLog: [{ at: now, text: draft.title.trim() || 'Séance d’étude' }],
    focusMode: draft.focusMode,
  };
  store.update((d) => {
    d.activeSession = s;
    d.settings.workMin = draft.workMin; d.settings.breakMin = draft.breakMin; d.settings.cycles = draft.cycles;
  });
  draft = null;
  await focus.askNotifications();
  sounds.startChoice(s.sound);
  if (s.focusMode) await enterFocus();
  renderRunning();
}

async function enterFocus() {
  await focus.enter({
    onLeave: () => {
      const s = store.get().activeSession;
      if (!s || s.phase !== 'work' || s.pausedAt) return;
      store.update((d) => { d.activeSession.leaves++; });
    },
    onReturn: (away) => {
      const s = store.get().activeSession;
      if (!s) return;
      if (s.phase === 'work' && !s.pausedAt) {
        store.update((d) => { d.activeSession.awaySec += away; });
        if (away > 3) showBanner(`Tu es sorti de ta bulle ${Math.round(away)} s. C’est noté. On reprend 💪`);
      }
      tick();
    },
  });
}

// ======================================================================
// Séance en cours
// ======================================================================
function phaseLabel(s) {
  if (s.phase === 'work') return `Étude · bloc ${s.cycle}/${s.plan.cycles}`;
  if (s.phase === 'break') return 'Pause';
  if (s.phase === 'longbreak') return 'Grande pause';
  if (s.phase === 'return') return 'Retour de pause';
  return '';
}

function phaseTotalMs(s) {
  if (s.phase === 'work') return s.plan.workMin * 60000;
  if (s.phase === 'break') return s.plan.breakMin * 60000;
  if (s.phase === 'longbreak') return s.plan.longBreakMin * 60000;
  return 1;
}

let bannerMsg = '';
function showBanner(msg) {
  bannerMsg = msg;
  const b = $('#run-banner');
  if (b) { b.textContent = msg; b.classList.remove('hidden'); }
  setTimeout(() => { bannerMsg = ''; $('#run-banner')?.classList.add('hidden'); }, 6000);
}

function renderRunning() {
  const s = store.get().activeSession;
  if (!s) return renderSetup();
  setTitle(s.title);
  if (s.focusMode && !focus.isActive()) enterFocus();
  const isBreak = s.phase === 'break' || s.phase === 'longbreak';
  const idea = store.settings().breakIdeas[(s.cycle - 1) % store.settings().breakIdeas.length];
  const hasSound = s.sound.type !== 'none';
  const sndState = sounds.state();
  const doneTasks = s.tasks.filter((t) => t.done).length;

  viewEl.innerHTML = `
    <div class="run-top">
      <button class="icon-btn" id="r-focus" aria-label="Plein écran">${s.focusMode ? '⤡' : '⤢'}</button>
      <button class="topic-btn run-title" id="r-topic"><span>En ce moment</span>${esc(currentTopic(s))} <i>✎</i></button>
      ${hasSound ? `<button class="icon-btn" id="r-sound" aria-label="Son">${sndState.playing ? '🔊' : '🔇'}</button>` : '<span style="width:42px"></span>'}
    </div>
    <div id="run-banner" class="banner ${bannerMsg ? '' : 'hidden'}">${esc(bannerMsg)}</div>

    <div class="timer-wrap">
      <div class="ring ${isBreak ? 'break' : ''} ${s.pausedAt ? 'paused' : ''} ${justStarted ? 'enter' : ''}" id="r-ring">
        <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="54" fill="none" stroke-width="5"/>
        <circle class="prog" id="r-prog" cx="60" cy="60" r="54" fill="none" stroke-width="5" stroke-dasharray="339.3" stroke-dashoffset="0"/></svg>
        <div class="inner">
          <div class="time" id="r-time">--:--</div>
          <div class="phase" id="r-phase">${s.pausedAt ? 'En pause' : phaseLabel(s)}</div>
        </div>
      </div>
    </div>

    ${isBreak ? `<p class="center muted break-idea">${esc(idea)}</p>` : ''}

    <div class="controls ${s.phase === 'return' ? 'hidden' : ''}">
      <button class="round" id="r-end" aria-label="Terminer">■</button>
      ${s.pausedAt
        ? '<button class="round main" id="r-resume" aria-label="Reprendre">▶</button>'
        : '<button class="round main" id="r-pause" aria-label="Pause">❚❚</button>'}
      <button class="round" id="r-skip" aria-label="${s.phase === 'work' ? 'Prendre ma pause' : 'Finir la pause'}">⏭</button>
    </div>

    ${isBreak ? '' : `
    <div class="run-bottom">
      <button class="ex-btn" id="r-ex-plus"><b id="r-ex">${s.exercisesDone}</b><span>exercice${s.exercisesDone > 1 ? 's' : ''}${s.exerciseGoal ? ` / ${s.exerciseGoal}` : ''}</span><i>＋</i></button>
      <button class="link-btn" id="r-tasks">Tâches${s.tasks.length ? ` ${doneTasks}/${s.tasks.length}` : ''}</button>
    </div>`}

    <div class="coach-bar">
      <button id="r-write"><span>💬</span>Écrire au coach</button>
      <button id="r-call" class="call"><span>📞</span>Appeler le coach</button>
    </div>
  `;

  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on('#r-pause', () => { store.update((d) => { d.activeSession.pausedAt = Date.now(); d.activeSession.pauseCount++; }); sounds.pause(); renderRunning(); });
  on('#r-resume', () => {
    store.update((d) => {
      const a = d.activeSession; const pausedMs = Date.now() - a.pausedAt;
      a.phaseEndsAt += pausedMs; a.pausedAt = null;
    });
    sounds.resume(); renderRunning();
  });
  on('#r-skip', () => advancePhase(true));
  on('#r-ex-plus', () => {
    store.update((d) => { d.activeSession.exercisesDone++; d.activeSession.exerciseLog.push(Date.now()); });
    const a = store.get().activeSession;
    $('#r-ex').textContent = a.exercisesDone;
    if (a.exerciseGoal && a.exercisesDone === a.exerciseGoal) toast('Objectif atteint 🎉');
    if (navigator.vibrate) navigator.vibrate(30);
  });
  on('#r-tasks', tasksSheet);
  on('#r-write', writeCoachFromSession);
  on('#r-call', callCoachFromSession);
  on('#r-topic', topicSheet);
  on('#r-end', endSessionFlow);
  on('#r-sound', () => { const st = sounds.state(); if (!st.sound) sounds.startChoice(s.sound); else sounds.toggle(); renderRunning(); });
  on('#r-focus', async () => {
    const want = !s.focusMode;
    store.update((d) => { d.activeSession.focusMode = want; });
    if (want) await enterFocus(); else await focus.exit();
    renderRunning();
  });

  justStarted = false;
  lastTick = Date.now();
  clearInterval(tickTimer);
  tickTimer = setInterval(tick, 500);
  tick();
  if (s.phase === 'return') afterBreakModal();
}


export function currentTopic(s) {
  const log = s?.topicLog;
  return log?.length ? log[log.length - 1].text : s?.title || '';
}

// « Sur quoi tu étudies en ce moment ? » — au clavier ou à la voix.
// Chaque changement est horodaté : le suivi calcule le temps passé par sujet,
// et le coach sait exactement sur quoi tu travailles.
function topicSheet() {
  const s = store.get().activeSession;
  const recent = [...new Set((s.topicLog || []).map((t) => t.text).reverse())].slice(1, 4);
  const lang = speech.langById(store.settings().coachLang);
  modal(`
    <h3>Tu étudies quoi, là ?</h3>
    <div class="row">
      <input id="tp-text" class="grow" value="${esc(currentTopic(s))}" placeholder="ex. : numéro 4b, règle de la chaîne">
      ${speech.canListen ? '<button class="icon-btn" id="tp-mic" aria-label="Le dire à voix haute" style="background:var(--card2);border-radius:50%">🎤</button>' : ''}
    </div>
    ${recent.length ? `<div class="chips" style="margin-top:10px">${recent.map((t) => `<span class="chip" data-t="${esc(t)}">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="actions">
      <button class="btn ghost" data-a="coach">Demander au coach</button>
      <button class="btn primary" data-a="ok">OK</button>
    </div>`,
  (m, close) => {
    const input = m.querySelector('#tp-text');
    input.select();
    m.querySelectorAll('[data-t]').forEach((c) => c.onclick = () => { input.value = c.dataset.t; });
    const mic = m.querySelector('#tp-mic');
    if (mic) mic.onclick = () => {
      if (speech.isListening()) { speech.stopListening(); return; }
      mic.classList.add('rec'); mic.style.background = 'var(--danger)';
      speech.listen(lang.speech, {
        onInterim: (t) => { input.value = t; },
        onResult: (t) => { input.value = t; },
        onEnd: () => { mic.classList.remove('rec'); mic.style.background = 'var(--card2)'; },
        onError: (e) => { if (e === 'not-allowed') toast('Autorise le micro pour parler.'); },
      });
    };
    m.querySelector('[data-a=ok]').onclick = () => close({ text: input.value.trim() });
    m.querySelector('[data-a=coach]').onclick = () => close({ text: input.value.trim(), coach: true });
  }).then((res) => {
    speech.stopListening();
    if (!res) return;
    if (res.text) setTopic(res.text);
    if (res.coach) { openCoachForSession(); return; }
    renderRunning();
  });
}

export function setTopic(text) {
  store.update((d) => {
    const a = d.activeSession; if (!a) return;
    a.topicLog = a.topicLog || [];
    if (currentTopic(a) !== text) a.topicLog.push({ at: Date.now(), text });
  });
}

// Feuille des tâches + correction du compteur, ouverte seulement quand on la demande.
function tasksSheet() {
  const draw = (m) => {
    const s = store.get().activeSession;
    m.querySelector('#t-list').innerHTML = s.tasks.length ? s.tasks.map((t) => `
      <label class="task ${t.done ? 'done' : ''}" style="margin:0;color:var(--text)"><input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''}><span class="task-text">${esc(t.text)}</span></label>`).join('') : '<p class="muted small">Aucune tâche.</p>';
    m.querySelectorAll('[data-task]').forEach((c) => c.onchange = () => {
      store.update((d) => { const t = d.activeSession.tasks.find((x) => x.id === c.dataset.task); t.done = c.checked; t.doneAt = c.checked ? Date.now() : null; });
      draw(m);
    });
  };
  modal(`
    <h3>Tâches</h3>
    <div id="t-list"></div>
    <div class="row" style="margin-top:8px"><input id="t-new" class="grow" placeholder="Ajouter une tâche" data-noautofocus="1"><button class="btn sm" id="t-add">+</button></div>
    <button class="link-btn" id="t-minus" style="margin-top:14px">Retirer un exercice du compteur</button>
    <div class="actions"><button class="btn primary" data-a="ok">OK</button></div>`,
  (m, close) => {
    draw(m);
    const add = () => {
      const v = m.querySelector('#t-new').value.trim(); if (!v) return;
      store.update((d) => { d.activeSession.tasks.push({ id: store.uid(), text: v, done: false }); });
      m.querySelector('#t-new').value = ''; draw(m);
    };
    m.querySelector('#t-add').onclick = add;
    m.querySelector('#t-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    m.querySelector('#t-minus').onclick = () => {
      store.update((d) => { const a = d.activeSession; if (a.exercisesDone > 0) { a.exercisesDone--; a.exerciseLog.pop(); } });
      toast(`${store.get().activeSession.exercisesDone} exercice(s)`);
    };
    m.querySelector('[data-a=ok]').onclick = () => close();
  }).then(() => renderRunning());
}


// Comptabilise le temps et change de phase quand le chrono arrive à zéro.
function tick() {
  const s = store.get().activeSession;
  if (!s) { clearInterval(tickTimer); return; }
  const now = Date.now();
  const delta = Math.max(0, (now - (lastTick || now)) / 1000);
  lastTick = now;

  if (s.phase === 'return') return;

  if (s.pausedAt) {
    s.pauseSec += delta;
  } else {
    const remainingBefore = (s.phaseEndsAt - (now - delta * 1000)) / 1000;
    const counted = Math.min(delta, Math.max(0, remainingBefore));
    if (s.phase === 'work') s.workSec += counted; else s.breakSec += counted;
  }
  store.save();

  const remaining = s.pausedAt ? (s.phaseEndsAt - s.pausedAt) / 1000 : (s.phaseEndsAt - now) / 1000;
  const t = $('#r-time');
  if (t) {
    t.textContent = fmtClock(remaining);
    const frac = Math.min(1, Math.max(0, 1 - (remaining * 1000) / phaseTotalMs(s)));
    $('#r-prog')?.setAttribute('stroke-dashoffset', String(339.3 * frac));
    const w = $('#r-work'); if (w) w.textContent = fmtDuration(s.workSec);
  }
  document.title = `${fmtClock(remaining)} · ${phaseLabel(s)}`;
  if (!s.pausedAt && remaining <= 0) advancePhase(false);
}

function advancePhase(manual) {
  const s = store.get().activeSession;
  if (!s) return;
  const now = Date.now();
  if (s.pausedAt) { s.pausedAt = null; }

  if (s.phase === 'work') {
    if (s.cycle >= s.plan.cycles) {
      chime(3);
      focus.notify('Séance terminée 🎉', 'Bravo ! Viens faire ton bilan.');
      store.save();
      return endSessionFlow({ finished: true });
    }
    const long = s.cycle % 4 === 0;
    s.phase = long ? 'longbreak' : 'break';
    s.phaseEndsAt = now + (long ? s.plan.longBreakMin : s.plan.breakMin) * 60000;
    if (!manual) { chime(2); focus.notify('Pause !', `Bloc ${s.cycle} terminé. Lève-toi, bouge, pas de téléphone.`); }
    sounds.pause();
  } else if (s.phase === 'break' || s.phase === 'longbreak') {
    s.phase = 'return';
    if (!manual) { chime(2); focus.notify('Fin de la pause', 'On revient : écris tes notes de retour.'); }
  }
  store.save();
  renderRunning();
}

// Le rituel de retour de pause : une consigne + des notes pour réactiver le cerveau.
let returnModalOpen = false;
async function afterBreakModal() {
  if (returnModalOpen) return;
  returnModalOpen = true;
  const s = store.get().activeSession;
  const prompts = store.settings().afterBreakPrompts;
  let pi = (s.cycle - 1) % prompts.length;
  const result = await modal(`
      <h3>De retour dans ta bulle 🧠</h3>
      <p class="banner info" id="m-prompt">${esc(prompts[pi])}</p>
      <textarea id="m-notes" placeholder="Écris ici, sans regarder tes notes…" style="min-height:130px"></textarea>
      <label for="m-topic">Tu repars sur quoi ?</label>
      <input id="m-topic" value="${esc(currentTopic(s))}">
      <button class="btn sm ghost" id="m-other" style="margin-top:8px">Autre consigne</button>
      <div class="actions"><button class="btn ghost" data-a="skip">Passer</button><button class="btn primary" data-a="go">Je repars</button></div>`,
    (m, close) => {
      m.querySelector('#m-other').onclick = () => { pi = (pi + 1) % prompts.length; m.querySelector('#m-prompt').textContent = prompts[pi]; };
      m.querySelector('[data-a=skip]').onclick = async () => {
        if (await confirmBox('Sûr ? C’est ce petit effort qui t’aide à retenir.', { ok: 'Passer quand même', cancel: 'Je l’écris' })) close({ text: '', topic: m.querySelector('#m-topic').value.trim() });
      };
      m.querySelector('[data-a=go]').onclick = () => close({ text: m.querySelector('#m-notes').value.trim(), topic: m.querySelector('#m-topic').value.trim() });
    }, { dismissable: false });
  returnModalOpen = false;
  if (result?.topic) setTopic(result.topic);
  const now = Date.now();
  store.update((d) => {
    const a = d.activeSession; if (!a) return;
    if (result?.text) a.notes.push({ at: now, prompt: prompts[pi], text: result.text });
    a.phase = 'work'; a.cycle++;
    a.phaseEndsAt = now + a.plan.workMin * 60000;
  });
  sounds.resume();
  if (!sounds.state().sound) sounds.startChoice(store.get().activeSession.sound);
  renderRunning();
}

// ======================================================================
// Fin de séance et bilan
// ======================================================================
async function endSessionFlow(opts = {}) {
  const s = store.get().activeSession;
  if (!s) return;
  if (!opts.finished && !(await confirmBox('Terminer la séance maintenant ?', { ok: 'Terminer' }))) return;
  clearInterval(tickTimer);
  const res = await modal(`
    <h3>${opts.finished ? 'Séance complétée 🎉' : 'Bilan de la séance'}</h3>
    <div class="grid3" style="margin:10px 0">
      <div class="stat"><b>${fmtDuration(s.workSec)}</b><span>étude</span></div>
      <div class="stat"><b>${s.exercisesDone}</b><span>exercices</span></div>
      <div class="stat"><b>${s.tasks.filter((t) => t.done).length}/${s.tasks.length}</b><span>tâches</span></div>
    </div>
    <label>Ta concentration, honnêtement ?</label>
    <div class="chips" id="m-focus">${[1, 2, 3, 4, 5].map((n) => `<span class="chip" data-v="${n}">${'★'.repeat(n)}</span>`).join('')}</div>
    <label>Ce que tu as compris (ou pas) aujourd’hui</label>
    <textarea id="m-comment" placeholder="ex. : Les dérivées en chaîne, OK. Je bloque encore sur les quotients."></textarea>
    <div class="actions"><button class="btn ghost" data-a="back">Continuer</button><button class="btn primary" data-a="save">Enregistrer</button></div>`,
  (m, close) => {
    let rating = 0;
    m.querySelectorAll('#m-focus .chip').forEach((c) => c.onclick = () => {
      rating = +c.dataset.v; m.querySelectorAll('#m-focus .chip').forEach((x) => x.classList.toggle('active', x === c));
    });
    m.querySelector('[data-a=back]').onclick = () => close(null);
    m.querySelector('[data-a=save]').onclick = () => close({ rating, comment: m.querySelector('#m-comment').value.trim() });
  }, { dismissable: false });

  if (!res) {
    if (opts.finished) {
      // séance finie mais il veut continuer : on ajoute un bloc
      store.update((d) => { const a = d.activeSession; a.plan.cycles++; a.phase = 'return'; });
    }
    lastTick = Date.now();
    return renderRunning();
  }
  store.update((d) => {
    const a = d.activeSession;
    a.endedAt = Date.now();
    a.focusRating = res.rating || null;
    a.comment = res.comment;
    delete a.phaseEndsAt; delete a.pausedAt;
    d.sessions.push(a);
    d.activeSession = null;
  });
  sounds.stop();
  await focus.exit();
  document.title = 'Bulle — ta bulle d’étude';
  toast('Séance enregistrée dans ton suivi ✔');
  renderSetup();
}
