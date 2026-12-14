// Onglet « Suivi » : examens, temps d'étude vs note, et toutes les stats de séances.
import * as store from './store.js';
import { bars, scatter } from './charts.js';
import { esc, $, $$, setTitle, modal, confirmBox, toast, fmtDuration, fmtDate, daysUntil } from './ui.js';
import * as reminders from './reminders.js';

// ---------- Calculs ----------
export function examStats(examId) {
  const d = store.get();
  const ss = d.sessions.filter((s) => s.examId === examId);
  const workSec = ss.reduce((a, s) => a + (s.workSec || 0), 0);
  const ex = ss.reduce((a, s) => a + (s.exercisesDone || 0), 0);
  const leaves = ss.reduce((a, s) => a + (s.leaves || 0), 0);
  const away = ss.reduce((a, s) => a + (s.awaySec || 0), 0);
  const notes = ss.reduce((a, s) => a + (s.notes?.length || 0), 0);
  const rated = ss.filter((s) => s.focusRating);
  const focusAvg = rated.length ? rated.reduce((a, s) => a + s.focusRating, 0) / rated.length : null;
  const tasks = ss.reduce((a, s) => a + s.tasks.length, 0);
  const tasksDone = ss.reduce((a, s) => a + s.tasks.filter((t) => t.done).length, 0);
  const days = new Set(ss.map((s) => new Date(s.startedAt).toDateString())).size;
  const coachMsgs = d.chats.filter((c) => c.examId === examId).reduce((a, c) => a + c.messages.filter((m) => m.role === 'user').length, 0);
  const reviews = d.reviews.filter((r) => r.examId === examId);
  return {
    sessions: ss, count: ss.length, workSec, hours: workSec / 3600, exercises: ex, leaves, away, notes, focusAvg,
    tasks, tasksDone, days, coachMsgs, reviewsDone: reviews.filter((r) => r.step > 0).length, reviewsTotal: reviews.length,
    exPerHour: workSec > 60 ? ex / (workSec / 3600) : 0,
    leavesPerHour: workSec > 60 ? leaves / (workSec / 3600) : 0,
  };
}

function globalStats() {
  const d = store.get();
  const now = new Date();
  const weekAgo = Date.now() - 7 * 86400000;
  const week = d.sessions.filter((s) => s.startedAt >= weekAgo);
  const weekSec = week.reduce((a, s) => a + (s.workSec || 0), 0);
  // série : jours consécutifs avec au moins 10 min d'étude, en partant d'aujourd'hui (ou d'hier)
  const perDay = {};
  d.sessions.forEach((s) => { const k = new Date(s.startedAt).toDateString(); perDay[k] = (perDay[k] || 0) + (s.workSec || 0); });
  let streak = 0;
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  if (!(perDay[day.toDateString()] >= 600)) day.setDate(day.getDate() - 1);
  while (perDay[day.toDateString()] >= 600) { streak++; day.setDate(day.getDate() - 1); }
  const totalSec = d.sessions.reduce((a, s) => a + (s.workSec || 0), 0);
  const leaves = d.sessions.reduce((a, s) => a + (s.leaves || 0), 0);
  const rated = d.sessions.filter((s) => s.focusRating);
  return {
    weekSec, streak, totalSec,
    exercises: d.sessions.reduce((a, s) => a + (s.exercisesDone || 0), 0),
    leavesPerHour: totalSec > 60 ? leaves / (totalSec / 3600) : 0,
    focusAvg: rated.length ? rated.reduce((a, s) => a + s.focusRating, 0) / rated.length : null,
    perDay,
  };
}

function last14(perDayFn) {
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const dd = new Date(); dd.setHours(0, 0, 0, 0); dd.setDate(dd.getDate() - i);
    out.push({ label: dd.getDate().toString(), value: Math.round(perDayFn(dd.toDateString()) / 60) });
  }
  return out;
}

// ---------- Vue principale ----------
export function render(el, params = []) {
  if (params[0] === 'examen' && params[1]) return renderExam(el, params[1]);
  setTitle('Suivi');
  const d = store.get();
  const g = globalStats();
  const upcoming = d.exams.filter((e) => e.grade == null || e.grade === '').sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const graded = d.exams.filter((e) => e.grade != null && e.grade !== '').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const points = graded.map((e) => ({ x: examStats(e.id).hours, y: +e.grade, label: e.name }));

  el.innerHTML = `
    <div class="big-stat"><b>${fmtDuration(g.weekSec)}</b><span>cette semaine${g.streak ? ` · ${g.streak} jour${g.streak > 1 ? 's' : ''} de suite 🔥` : ''}</span></div>

    <div class="row between" style="margin-top:18px"><h2 style="margin:0">Examens</h2><button class="icon-btn" id="t-add" aria-label="Ajouter un examen">＋</button></div>
    ${upcoming.length || graded.length ? '' : '<p class="muted small">Ajoute tes examens pour voir ton temps d’étude par examen et recevoir des rappels.</p>'}
    <div class="row" style="gap:8px;margin:6px 0 10px">
      <button class="btn sm ghost grow" id="t-import">⤓ Importer d’Omnivox</button>
      ${upcoming.length ? '<button class="btn sm ghost grow" id="t-cal">📅 Rappels au calendrier</button>' : ''}
    </div>
    ${upcoming.map(examRow).join('')}
    ${graded.map(examRow).join('')}

    <details class="more" style="margin-top:22px">
      <summary>Plus de détails</summary>
      <h2>14 derniers jours</h2>
      <div class="card tight">${bars(last14((k) => g.perDay[k] || 0), { fmt: (v) => `${v}` })}
        <div class="legend"><span>minutes d’étude par jour</span></div>
      </div>
      <div class="grid3">
        <div class="stat"><b>${g.exercises}</b><span>exercices</span></div>
        <div class="stat"><b>${g.focusAvg ? g.focusAvg.toFixed(1) + '★' : '—'}</b><span>concentration</span></div>
        <div class="stat"><b>${g.leavesPerHour.toFixed(1)}</b><span>sorties / h</span></div>
      </div>
      ${points.length ? `
        <h2>Temps d’étude vs note</h2>
        <div class="card tight">${scatter(points, { xLabel: 'heures étudiées', yLabel: 'note %' })}<p class="muted small">${insight(points)}</p></div>` : ''}
      <h2>Dernières séances</h2>
      ${d.sessions.length ? [...d.sessions].reverse().slice(0, 15).map(sessionRow).join('') : '<p class="muted small">Aucune séance encore.</p>'}
    </details>
  `;
  $('#t-add').onclick = async () => { if (await editExamModal()) render(el); };
  $('#t-import').onclick = async () => { if (await reminders.importExamsModal()) render(el); };
  $('#t-cal')?.addEventListener('click', reminders.exportCalendar);
  $$('[data-exam]', el).forEach((c) => c.onclick = () => { location.hash = `#/suivi/examen/${c.dataset.exam}`; });
  $$('[data-session]', el).forEach((c) => c.onclick = () => sessionModal(c.dataset.session));
}

function examRow(e) {
  const st = examStats(e.id);
  const dleft = daysUntil(e.date);
  const has = e.grade != null && e.grade !== '';
  const right = has
    ? `<span class="pill ${+e.grade >= (+e.targetGrade || 60) ? 'ok' : 'danger'}">${e.grade} %</span>`
    : dleft == null ? '' : dleft < 0 ? '<span class="pill warn">note ?</span>' : `<span class="pill ${dleft <= 3 ? 'danger' : dleft <= 7 ? 'warn' : 'accent'}">J-${dleft}</span>`;
  return `<div class="list-row" data-exam="${e.id}"><div class="grow"><div>${esc(e.name)}</div><div class="sub">${st.hours.toFixed(1)} h d’étude</div></div>${right}</div>`;
}

function insight(points) {
  if (points.length < 2) return 'Entre la note de quelques examens de plus pour voir si plus d’heures = meilleure note chez toi.';
  const withPer = points.filter((p) => p.x > 0.2).map((p) => ({ ...p, per: p.y / p.x }));
  const best = withPer.sort((a, b) => b.y - a.y)[0];
  const n = points.length, mx = points.reduce((a, p) => a + p.x, 0) / n, my = points.reduce((a, p) => a + p.y, 0) / n;
  const b = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / (points.reduce((a, p) => a + (p.x - mx) ** 2, 0) || 1);
  let txt = b > 0.3 ? `Chez toi, chaque heure d’étude de plus vaut environ +${b.toFixed(1)} point.` : b < -0.3 ? 'Plus d’heures ne donne pas de meilleures notes ici : regarde plutôt la qualité (sorties de la bulle, exercices faits, coach).' : 'Pas encore de lien clair entre tes heures et tes notes.';
  if (best) txt += ` Meilleur résultat : ${best.label} (${best.y} % avec ${best.x.toFixed(1)} h).`;
  return esc(txt);
}

function sessionRow(s) {
  const exam = s.examId ? store.examById(s.examId) : null;
  return `
    <div class="card tight clickable" data-session="${s.id}">
      <div class="row between"><b class="grow">${esc(s.title)}</b><span class="muted small">${fmtDate(s.startedAt, { weekday: 'short', day: 'numeric', month: 'short' })}</span></div>
      <div class="muted small">${exam ? esc(exam.name) + ' · ' : ''}${fmtDuration(s.workSec)} · ${s.exercisesDone} ex. · ${s.leaves} sortie${s.leaves > 1 ? 's' : ''}${s.focusRating ? ` · ${'★'.repeat(s.focusRating)}` : ''}</div>
    </div>`;
}

function topicsHtml(s) {
  const log = s.topicLog || [];
  if (log.length < 1) return '';
  const end = s.endedAt || Date.now();
  const per = {};
  log.forEach((t, i) => { const until = i + 1 < log.length ? log[i + 1].at : end; per[t.text] = (per[t.text] || 0) + (until - t.at) / 1000; });
  const rows = Object.entries(per).sort((a, b) => b[1] - a[1]);
  return `<h3>Sur quoi tu as étudié</h3>${rows.map(([t, sec]) => `<div class="task"><span class="task-text">${esc(t)}</span><span class="muted small">${fmtDuration(sec)}</span></div>`).join('')}<div style="height:10px"></div>`;
}

function sessionModal(id) {
  const s = store.get().sessions.find((x) => x.id === id);
  if (!s) return;
  const exam = s.examId ? store.examById(s.examId) : null;
  modal(`
    <h3>${esc(s.title)}</h3>
    <p class="muted small">${exam ? esc(exam.name) + ' · ' : ''}${fmtDate(s.startedAt, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
    <div class="grid3" style="margin:10px 0">
      <div class="stat"><b>${fmtDuration(s.workSec)}</b><span>étude</span></div>
      <div class="stat"><b>${fmtDuration(s.breakSec)}</b><span>pauses</span></div>
      <div class="stat"><b>${fmtDuration(s.pauseSec)}</b><span>arrêts (${s.pauseCount})</span></div>
      <div class="stat"><b>${s.exercisesDone}${s.exerciseGoal ? '/' + s.exerciseGoal : ''}</b><span>exercices</span></div>
      <div class="stat"><b>${s.leaves}</b><span>sorties</span></div>
      <div class="stat"><b>${fmtDuration(s.awaySec)}</b><span>hors bulle</span></div>
    </div>
    ${topicsHtml(s)}
    ${s.tasks.length ? `<h3>Tâches</h3>${s.tasks.map((t) => `<div class="task ${t.done ? 'done' : ''}"><span>${t.done ? '✔' : '○'}</span><span class="task-text">${esc(t.text)}</span></div>`).join('')}` : ''}
    ${s.notes.length ? `<h3 style="margin-top:12px">Notes de retour de pause</h3>${s.notes.map((n) => `<div class="card tight"><div class="muted small">${esc(n.prompt)}</div><div style="white-space:pre-wrap">${esc(n.text)}</div></div>`).join('')}` : ''}
    ${s.comment ? `<h3 style="margin-top:12px">Bilan</h3><p style="white-space:pre-wrap">${esc(s.comment)}</p>` : ''}
    <div class="actions"><button class="btn danger" data-a="del">Supprimer</button><button class="btn primary" data-a="ok">Fermer</button></div>`,
  (m, close) => {
    m.querySelector('[data-a=ok]').onclick = () => close();
    m.querySelector('[data-a=del]').onclick = async () => {
      if (await confirmBox('Supprimer cette séance du suivi ?', { ok: 'Supprimer', danger: true })) {
        store.update((d) => { d.sessions = d.sessions.filter((x) => x.id !== id); });
        close(); window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    };
  });
}

// ---------- Détail d'un examen ----------
function renderExam(el, id) {
  const e = store.examById(id);
  if (!e) { location.hash = '#/suivi'; return; }
  setTitle(e.name);
  const st = examStats(id);
  const perDay = {};
  st.sessions.forEach((s) => { const k = new Date(s.startedAt).toDateString(); perDay[k] = (perDay[k] || 0) + (s.workSec || 0); });
  const dleft = daysUntil(e.date);
  const has = e.grade != null && e.grade !== '';
  const others = store.get().exams.filter((x) => x.id !== id && x.grade != null && x.grade !== '');
  const avgPerHour = others.length ? others.reduce((a, x) => a + (+x.grade) / Math.max(0.5, examStats(x.id).hours), 0) / others.length : null;

  el.innerHTML = `
    <a href="#/suivi" class="small">← Tous les examens</a>
    <div class="card" style="margin-top:10px">
      <div class="row between"><h3 class="grow">${esc(e.name)}</h3><button class="btn sm ghost" id="x-edit">Modifier</button></div>
      <div class="muted small">${esc(e.course || '')}${e.date ? ` · ${e.date}` : ''}${e.weight ? ` · compte pour ${e.weight} %` : ''}</div>
      ${has
        ? `<div class="row" style="margin-top:12px"><div class="stat grow"><b>${e.grade} %</b><span>note obtenue</span></div><div class="stat grow"><b>${e.targetGrade ? e.targetGrade + ' %' : '—'}</b><span>note visée</span></div><div class="stat grow"><b>${st.hours > 0 ? (e.grade / st.hours).toFixed(1) : '—'}</b><span>points / heure</span></div></div>`
        : `<div class="banner ${dleft != null && dleft <= 7 ? '' : 'info'}" style="margin:12px 0 0">${dleft == null ? 'Pas de date d’examen.' : dleft < 0 ? 'L’examen est passé : entre ta note pour compléter ton suivi.' : `Examen dans <b>${dleft} jour${dleft > 1 ? 's' : ''}</b>. ${st.hours.toFixed(1)} h étudiées jusqu’ici.`}</div>
           <button class="btn primary block" id="x-grade" style="margin-top:10px">Entrer ma note</button>`}
    </div>

    <div class="grid3">
      <div class="stat"><b>${st.hours.toFixed(1)} h</b><span>étude</span></div>
      <div class="stat"><b>${st.count}</b><span>séances</span></div>
      <div class="stat"><b>${st.exercises}</b><span>exercices</span></div>
    </div>
    <details class="more">
    <summary>Toutes les stats</summary>
    <div class="grid3" style="margin-top:8px">
      <div class="stat"><b>${st.days}</b><span>jours différents</span></div>
      <div class="stat"><b>${st.exPerHour.toFixed(1)}</b><span>exercices / h</span></div>
      <div class="stat"><b>${st.focusAvg ? st.focusAvg.toFixed(1) + '★' : '—'}</b><span>concentration</span></div>
      <div class="stat"><b>${st.leaves}</b><span>sorties de bulle</span></div>
      <div class="stat"><b>${fmtDuration(st.away)}</b><span>temps dehors</span></div>
      <div class="stat"><b>${st.notes}</b><span>notes de retour</span></div>
      <div class="stat"><b>${st.tasksDone}/${st.tasks}</b><span>tâches faites</span></div>
      <div class="stat"><b>${st.coachMsgs}</b><span>échanges coach</span></div>
      <div class="stat"><b>${st.reviewsDone}/${st.reviewsTotal}</b><span>révisions faites</span></div>
    </div>
    ${has && avgPerHour ? `<p class="muted small" style="margin-top:8px">Sur tes autres examens, tu fais en moyenne ${avgPerHour.toFixed(1)} points par heure d’étude.</p>` : ''}
    <h2>Étude par jour (14 derniers jours)</h2>
    <div class="card tight">${bars(last14((k) => perDay[k] || 0))}</div>

    <h2>Séances pour cet examen</h2>
    ${st.sessions.length ? [...st.sessions].reverse().map(sessionRow).join('') : '<p class="muted">Aucune séance liée à cet examen pour l’instant.</p>'}
    <button class="link-btn" id="x-del" style="margin-top:16px;color:var(--danger)">Supprimer l’examen</button>
    </details>
  `;
  $('#x-edit').onclick = async () => { if (await editExamModal(e)) renderExam(el, id); };
  const g = $('#x-grade'); if (g) g.onclick = async () => { if (await editExamModal(e, { gradeOnly: true })) renderExam(el, id); };
  $$('[data-session]', el).forEach((c) => c.onclick = () => sessionModal(c.dataset.session));
  $('#x-del').onclick = async () => {
    if (await confirmBox('Supprimer cet examen ? Les séances restent dans ton historique.', { ok: 'Supprimer', danger: true })) {
      store.update((d) => { d.exams = d.exams.filter((x) => x.id !== id); d.sessions.forEach((s) => { if (s.examId === id) s.examId = null; }); });
      location.hash = '#/suivi';
    }
  };
}

// ---------- Créer / modifier un examen ----------
export function editExamModal(exam = null, { gradeOnly = false } = {}) {
  const e = exam || {};
  return modal(`
    <h3>${gradeOnly ? 'Ta note' : exam ? 'Modifier l’examen' : 'Nouvel examen'}</h3>
    <div class="${gradeOnly ? 'hidden' : ''}">
      <label for="e-name">Nom</label><input id="e-name" placeholder="ex. : Intra Calcul 1" value="${esc(e.name || '')}">
      <label for="e-course">Cours</label><input id="e-course" placeholder="ex. : 201-NYA" value="${esc(e.course || '')}">
      <div class="grid2">
        <div><label for="e-date">Date</label><input id="e-date" type="date" value="${esc(e.date || '')}"></div>
        <div><label for="e-weight">Pondération (%)</label><input id="e-weight" type="number" inputmode="decimal" value="${esc(e.weight || '')}"></div>
      </div>
      <label for="e-target">Note visée (%)</label><input id="e-target" type="number" inputmode="decimal" value="${esc(e.targetGrade || '')}">
    </div>
    <label for="e-grade">Note obtenue (%) ${gradeOnly ? '' : '— laisse vide si pas encore passé'}</label>
    <input id="e-grade" type="number" inputmode="decimal" min="0" max="100" value="${esc(e.grade ?? '')}">
    <div class="actions"><button class="btn ghost" data-a="no">Annuler</button><button class="btn primary" data-a="ok">Enregistrer</button></div>`,
  (m, close) => {
    m.querySelector('[data-a=no]').onclick = () => close(null);
    m.querySelector('[data-a=ok]').onclick = () => {
      const v = (id) => m.querySelector(id).value.trim();
      const name = v('#e-name');
      if (!name) { toast('Donne un nom à l’examen'); return; }
      const rec = {
        ...e, id: e.id || store.uid(), name, course: v('#e-course'), date: v('#e-date'),
        weight: v('#e-weight'), targetGrade: v('#e-target'), grade: v('#e-grade') === '' ? null : Math.min(100, Math.max(0, +v('#e-grade'))),
        createdAt: e.createdAt || Date.now(),
      };
      store.update((d) => {
        const i = d.exams.findIndex((x) => x.id === rec.id);
        if (i >= 0) d.exams[i] = rec; else d.exams.push(rec);
      });
      close(rec);
    };
  });
}
