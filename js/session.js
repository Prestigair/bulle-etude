// Onglet « Séance » : créer une séance, la vivre (minuterie, pauses, exercices, tâches),
// puis la clôturer avec un bilan. L'état de la séance en cours est sauvegardé en continu :
// si tu fermes l'appli par erreur, tu la retrouves où tu l'avais laissée.
import * as store from './store.js';
import * as sounds from './sounds.js';
import * as focus from './focus.js';
import { esc, $, $$, setTitle, toast, modal, confirmBox, fmtClock, fmtDuration, daysUntil, chime } from './ui.js';
import { editExamModal } from './tracking.js';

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
  setTitle('Créer une séance');
  if (!draft) draft = newDraft();
  const d = store.get();
  const exams = d.exams.filter((e) => !e.grade);
  const upcoming = exams.filter((e) => daysUntil(e.date) !== null && daysUntil(e.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2);
  const todaySec = d.sessions.filter((s) => new Date(s.startedAt).toDateString() === new Date().toDateString())
    .reduce((a, s) => a + (s.workSec || 0), 0);
  const allS = sounds.allSounds().filter((s) => !s.remote);

  viewEl.innerHTML = `
    <div class="grid2" style="margin-bottom:12px">
      <div class="stat"><b>${fmtDuration(todaySec)}</b><span>étudié aujourd’hui</span></div>
      <div class="stat"><b>${upcoming[0] ? `J-${daysUntil(upcoming[0].date)}` : '—'}</b><span>${upcoming[0] ? esc(upcoming[0].name) : 'aucun examen à venir'}</span></div>
    </div>

    <div class="card">
      <label for="f-exam">Pour quel examen ?</label>
      <div class="row">
        <select id="f-exam" class="grow">
          <option value="">Aucun examen précis</option>
          ${exams.map((e) => `<option value="${e.id}" ${e.id === draft.examId ? 'selected' : ''}>${esc(e.name)}${e.date ? ` · ${e.date}` : ''}</option>`).join('')}
        </select>
        <button class="btn sm ghost" id="f-new-exam">+ Examen</button>
      </div>
      <label for="f-title">Sur quoi tu travailles ?</label>
      <input id="f-title" placeholder="ex. : Chapitre 4, dérivées — exercices 1 à 12" value="${esc(draft.title)}">
    </div>

    <div class="card">
      <h3>Ce que tu as à faire</h3>
      <p class="muted small">Ajoute chaque chose à faire. Tu vas les cocher pendant la séance.</p>
      <div id="f-tasks">${draft.tasks.map((t, i) => `
        <div class="task"><span class="task-text">${esc(t.text)}</span><button class="icon-btn" data-del="${i}" aria-label="Retirer">✕</button></div>`).join('')}
      </div>
      <div class="row" style="margin-top:8px">
        <input id="f-task" class="grow" placeholder="ex. : Relire la théorie p. 45-52">
        <button class="btn sm" id="f-add-task">Ajouter</button>
      </div>
      <label for="f-goal">Objectif d’exercices (facultatif)</label>
      <input id="f-goal" type="number" inputmode="numeric" min="0" placeholder="ex. : 12" value="${esc(draft.exerciseGoal)}">
    </div>

    <div class="card">
      <h3>Ta musique</h3>
      <select id="f-sound">
        <option value="none:">Silence</option>
        ${d.playlists.length ? `<optgroup label="Mes listes de lecture">${d.playlists.map((p) => `<option value="playlist:${p.id}" ${draft.sound.type === 'playlist' && draft.sound.id === p.id ? 'selected' : ''}>▶ ${esc(p.name)}</option>`).join('')}</optgroup>` : ''}
        ${sounds.CATEGORIES.map((c) => {
          const items = allS.filter((s) => s.cat === c.id);
          return items.length ? `<optgroup label="${esc(c.name)}">${items.map((s) => `<option value="sound:${s.id}" ${draft.sound.type === 'sound' && draft.sound.id === s.id ? 'selected' : ''}>${s.emoji} ${esc(s.name)}</option>`).join('')}</optgroup>` : '';
        }).join('')}
      </select>
      <button class="btn sm ghost" id="f-preview" style="margin-top:8px">Écouter un aperçu</button>
    </div>

    <div class="card">
      <h3>Rythme</h3>
      <div class="chips" id="f-presets">
        ${PRESETS.map((p) => `<span class="chip ${p.work === draft.workMin && p.brk === draft.breakMin ? 'active' : ''}" data-w="${p.work}" data-b="${p.brk}">${p.label}</span>`).join('')}
      </div>
      <div class="grid3" style="margin-top:6px">
        <div><label for="f-work">Étude (min)</label><input id="f-work" type="number" inputmode="numeric" min="1" value="${draft.workMin}"></div>
        <div><label for="f-break">Pause (min)</label><input id="f-break" type="number" inputmode="numeric" min="1" value="${draft.breakMin}"></div>
        <div><label for="f-cycles">Blocs</label><input id="f-cycles" type="number" inputmode="numeric" min="1" max="12" value="${draft.cycles}"></div>
      </div>
      <p class="muted small" id="f-total"></p>
      <label class="row" style="color:var(--text);margin-top:12px"><input type="checkbox" id="f-focus" ${draft.focusMode ? 'checked' : ''}> Mode focus (plein écran, écran allumé, sorties comptées)</label>
    </div>

    <button class="btn primary big block" id="f-start">Lancer la séance</button>
    <p class="muted small center" style="margin-top:10px">Astuce : mets ton téléphone en « Ne pas déranger » avant de lancer. ${focus.isStandalone() ? '' : 'Et installe Bulle sur ton écran d’accueil pour le vrai plein écran.'}</p>
  `;

  const syncDraft = () => {
    draft.examId = $('#f-exam').value;
    draft.title = $('#f-title').value;
    draft.exerciseGoal = $('#f-goal').value;
    const [type, id] = $('#f-sound').value.split(':');
    draft.sound = { type, id };
    draft.workMin = Math.max(1, +$('#f-work').value || 25);
    draft.breakMin = Math.max(1, +$('#f-break').value || 5);
    draft.cycles = Math.min(12, Math.max(1, +$('#f-cycles').value || 1));
    draft.focusMode = $('#f-focus').checked;
    const total = draft.workMin * draft.cycles + draft.breakMin * (draft.cycles - 1);
    $('#f-total').textContent = `Durée totale : ${fmtDuration(total * 60)} (${draft.cycles} × ${draft.workMin} min d’étude, pauses de ${draft.breakMin} min entre les blocs).`;
  };
  syncDraft();
  $$('input, select', viewEl).forEach((i) => i.addEventListener('change', syncDraft));
  $$('#f-work, #f-break, #f-cycles', viewEl).forEach((i) => i.addEventListener('input', () => { syncDraft(); $$('#f-presets .chip').forEach((c) => c.classList.remove('active')); }));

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
  $$('#f-presets .chip').forEach((c) => c.onclick = () => {
    syncDraft(); draft.workMin = +c.dataset.w; draft.breakMin = +c.dataset.b; renderSetup();
  });
  $('#f-new-exam').onclick = async () => {
    syncDraft();
    const ex = await editExamModal();
    if (ex) { draft.examId = ex.id; renderSetup(); }
  };
  $('#f-preview').onclick = () => {
    syncDraft();
    const st = sounds.state();
    if (st.playing) { sounds.stop(); return; }
    if (draft.sound.type === 'none') { toast('Choisis un son d’abord'); return; }
    sounds.startChoice(draft.sound);
  };
  $('#f-start').onclick = () => { syncDraft(); startSession(); };
}

// ======================================================================
// Démarrage
// ======================================================================
async function startSession() {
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
  const exam = s.examId ? store.examById(s.examId) : null;
  const isBreak = s.phase === 'break' || s.phase === 'longbreak';
  const idea = store.settings().breakIdeas[(s.cycle - 1) % store.settings().breakIdeas.length];
  const sndName = s.sound.type === 'sound' ? sounds.soundById(s.sound.id)?.name : s.sound.type === 'playlist' ? store.get().playlists.find((p) => p.id === s.sound.id)?.name : '';
  const sndState = sounds.state();

  viewEl.innerHTML = `
    <div class="row between" style="margin-bottom:6px">
      <div class="grow">
        <div style="font-weight:700">${esc(s.title)}</div>
        <div class="muted small">${exam ? esc(exam.name) : 'Séance libre'}${sndName ? ` · ♫ ${esc(sndName)}` : ''}</div>
      </div>
      ${sndName ? `<button class="icon-btn" id="r-sound" aria-label="Son">${sndState.playing ? '🔊' : '🔈'}</button>` : ''}
    </div>
    <div id="run-banner" class="banner ${bannerMsg ? '' : 'hidden'}">${esc(bannerMsg)}</div>

    <div class="timer-wrap">
      <div class="ring ${isBreak ? 'break' : ''} ${s.pausedAt ? 'paused' : ''}" id="r-ring">
        <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="54" fill="none" stroke-width="8"/>
        <circle class="prog" id="r-prog" cx="60" cy="60" r="54" fill="none" stroke-width="8" stroke-dasharray="339.3" stroke-dashoffset="0"/></svg>
        <div class="inner">
          <div class="time" id="r-time">--:--</div>
          <div class="phase" id="r-phase">${s.pausedAt ? 'En pause' : phaseLabel(s)}</div>
        </div>
      </div>
    </div>

    ${isBreak ? `<div class="banner teal"><b>Pendant ta pause :</b> ${esc(idea)}<br><span class="small muted">À la fin, je vais te demander d’écrire quelques notes pour réveiller ton cerveau.</span></div>` : ''}

    <div class="row ${s.phase === 'return' ? 'hidden' : ''}" style="margin:14px 0">
      ${s.pausedAt
        ? '<button class="btn primary grow" id="r-resume">▶ Reprendre</button>'
        : '<button class="btn grow" id="r-pause">⏸ Pause</button>'}
      ${s.phase === 'work' ? '<button class="btn ghost grow" id="r-skip">Prendre ma pause</button>' : '<button class="btn ghost grow" id="r-skip">Finir la pause</button>'}
    </div>

    <div class="card">
      <div class="row between"><h3>Exercices faits</h3>${s.exerciseGoal ? `<span class="pill accent">objectif ${s.exerciseGoal}</span>` : ''}</div>
      <div class="counter" style="margin-top:6px">
        <button class="btn" id="r-ex-minus" aria-label="Retirer un exercice">−</button>
        <b id="r-ex">${s.exercisesDone}</b>
        <button class="btn primary" id="r-ex-plus" aria-label="Ajouter un exercice">+</button>
      </div>
    </div>

    <div class="card">
      <h3>À faire</h3>
      ${s.tasks.length ? s.tasks.map((t) => `
        <label class="task ${t.done ? 'done' : ''}" style="margin:0;color:var(--text)"><input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''}><span class="task-text">${esc(t.text)}</span></label>`).join('') : '<p class="muted small">Aucune tâche. Ajoute-en une si tu veux.</p>'}
      <div class="row" style="margin-top:8px"><input id="r-task" class="grow" placeholder="Ajouter une tâche"><button class="btn sm" id="r-add-task">+</button></div>
    </div>

    <div class="grid3">
      <div class="stat"><b id="r-work">${fmtDuration(s.workSec)}</b><span>étude</span></div>
      <div class="stat"><b>${s.leaves}</b><span>sorties</span></div>
      <div class="stat"><b>${s.notes.length}</b><span>notes</span></div>
    </div>

    <button class="btn danger block" id="r-end" style="margin-top:16px">Terminer la séance</button>
    ${s.focusMode ? '' : '<button class="btn ghost block" id="r-focus" style="margin-top:8px">Activer le mode focus</button>'}
    ${s.focusMode ? `<button class="btn ghost block small" id="r-exit-focus" style="margin-top:8px">Quitter le plein écran</button>` : ''}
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
    $('#r-ex').textContent = store.get().activeSession.exercisesDone;
    const a = store.get().activeSession;
    if (a.exerciseGoal && a.exercisesDone === a.exerciseGoal) toast('Objectif atteint 🎉');
    if (navigator.vibrate) navigator.vibrate(30);
  });
  on('#r-ex-minus', () => {
    store.update((d) => { const a = d.activeSession; if (a.exercisesDone > 0) { a.exercisesDone--; a.exerciseLog.pop(); } });
    $('#r-ex').textContent = store.get().activeSession.exercisesDone;
  });
  $$('[data-task]', viewEl).forEach((c) => c.onchange = () => {
    store.update((d) => { const t = d.activeSession.tasks.find((x) => x.id === c.dataset.task); t.done = c.checked; t.doneAt = c.checked ? Date.now() : null; });
    renderRunning();
  });
  const addTask = () => {
    const v = $('#r-task').value.trim(); if (!v) return;
    store.update((d) => { d.activeSession.tasks.push({ id: store.uid(), text: v, done: false }); });
    renderRunning();
  };
  on('#r-add-task', addTask);
  $('#r-task').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTask(); });
  on('#r-end', endSessionFlow);
  on('#r-sound', () => { const st = sounds.state(); if (!st.sound) sounds.startChoice(s.sound); else sounds.toggle(); renderRunning(); });
  on('#r-focus', async () => { store.update((d) => { d.activeSession.focusMode = true; }); await enterFocus(); renderRunning(); });
  on('#r-exit-focus', async () => { store.update((d) => { d.activeSession.focusMode = false; }); await focus.exit(); renderRunning(); });

  lastTick = Date.now();
  clearInterval(tickTimer);
  tickTimer = setInterval(tick, 500);
  tick();
  if (s.phase === 'return') afterBreakModal();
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
      <button class="btn sm ghost" id="m-other" style="margin-top:8px">Autre consigne</button>
      <div class="actions"><button class="btn ghost" data-a="skip">Passer</button><button class="btn primary" data-a="go">Je repars</button></div>`,
    (m, close) => {
      m.querySelector('#m-other').onclick = () => { pi = (pi + 1) % prompts.length; m.querySelector('#m-prompt').textContent = prompts[pi]; };
      m.querySelector('[data-a=skip]').onclick = async () => {
        if (await confirmBox('Sûr ? C’est ce petit effort qui t’aide à retenir.', { ok: 'Passer quand même', cancel: 'Je l’écris' })) close({ text: '' });
      };
      m.querySelector('[data-a=go]').onclick = () => close({ text: m.querySelector('#m-notes').value.trim() });
    }, { dismissable: false });
  returnModalOpen = false;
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
