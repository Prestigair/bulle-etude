// Rappels d'examens.
// 1) Import : une capture (ou un copier-coller) de la liste d'évaluations d'Omnivox/Léa,
//    lue par Claude, devient une liste d'examens à confirmer.
// 2) Calendrier : on fabrique un fichier .ics avec des séances d'étude et des alarmes.
//    Le calendrier du téléphone envoie ensuite les notifications, même appli fermée,
//    sans serveur (un site web seul ne peut pas planifier de notifications).
// 3) Dans l'appli : à l'ouverture, un rappel si un examen approche.
import * as store from './store.js';
import { esc, $, $$, toast, modal, daysUntil, fmtDuration, downscaleImage, blobToBase64 } from './ui.js';
import { claudeClient, claudeParams } from './coach.js';
import * as focus from './focus.js';

export const DEFAULT_DAYS = [14, 7, 3, 1];

function upcomingExams() {
  return store.get().exams.filter((e) => (e.grade == null || e.grade === '') && e.date && (daysUntil(e.date) ?? -1) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function studiedSec(examId) {
  return store.get().sessions.filter((s) => s.examId === examId).reduce((t, s) => t + (s.workSec || 0), 0);
}

// ---------- 1) Import depuis Omnivox / Léa ----------
async function extractExams({ text, blobs }) {
  const c = claudeClient();
  const today = new Date().toISOString().slice(0, 10);
  const content = [];
  for (const b of blobs) content.push({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await blobToBase64(b) } });
  content.push({ type: 'text', text: `${text ? `Texte copié par l’élève :\n"""\n${text}\n"""\n\n` : ''}Ce contenu vient du portail scolaire de l’élève (Omnivox, Léa, MIO, plan de cours ou agenda). Nous sommes le ${today}. Trouve tous les examens et évaluations à venir ou passés qui ont une date (examens, intras, finaux, quiz, travaux notés, labos notés). Si l’année manque, choisis la plus proche date à venir dans l’année scolaire en cours.
Réponds UNIQUEMENT avec un tableau JSON, sans texte autour :
[{"name": "nom court de l’évaluation", "course": "nom ou code du cours", "date": "AAAA-MM-JJ", "weight": pondération en % (nombre) ou null}]
S’il n’y a rien, réponds [].` });
  const res = await c.beta.messages.create({
    ...claudeParams(), max_tokens: 4000, output_config: { effort: 'low' },
    messages: [{ role: 'user', content }],
  });
  if (res.stop_reason === 'refusal') throw new Error('Le modèle a refusé de lire ce contenu.');
  const out = res.content.filter((x) => x.type === 'text').map((x) => x.text).join('');
  const m = out.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('Je n’ai trouvé aucun examen là-dedans.');
  return JSON.parse(m[0]).filter((e) => e && e.name && /^\d{4}-\d{2}-\d{2}$/.test(e.date || ''));
}

export async function importExamsModal() {
  let blobs = [];
  const got = await modal(`
    <h3>Importer mes examens</h3>
    <p class="muted small">Dans Omnivox, ouvre Léa → « Évaluations » (ou ton calendrier) et fais une capture d’écran. Tu peux aussi copier-coller la liste ou ton plan de cours.</p>
    <label class="btn block" style="margin:10px 0 0">📷 Choisir des captures<input type="file" id="im-files" accept="image/*" multiple hidden></label>
    <div class="thumbs" id="im-thumbs" style="margin-top:8px"></div>
    <label for="im-text">ou colle le texte ici</label>
    <textarea id="im-text" rows="4" placeholder="Intra Chimie — 12 février — 25 %…" data-noautofocus="1"></textarea>
    <div class="actions"><button class="btn ghost" data-a="no">Annuler</button><button class="btn primary" data-a="ok">Lire</button></div>`,
  (m, close) => {
    m.querySelector('#im-files').onchange = async (e) => {
      for (const f of e.target.files) blobs.push(await downscaleImage(f));
      m.querySelector('#im-thumbs').innerHTML = blobs.map((b) => `<img src="${URL.createObjectURL(b)}" alt="">`).join('');
    };
    m.querySelector('[data-a=no]').onclick = () => close(null);
    m.querySelector('[data-a=ok]').onclick = () => {
      const text = m.querySelector('#im-text').value.trim();
      if (!text && !blobs.length) { toast('Ajoute une capture ou du texte'); return; }
      close({ text, blobs });
    };
  });
  if (!got) return false;
  toast('Lecture de tes examens…');
  let found;
  try { found = await extractExams(got); } catch (err) {
    toast(String(err?.message) === 'NO_KEY' ? 'Ajoute ta clé API Claude dans les Réglages' : 'Oups : ' + String(err?.message || err).slice(0, 120));
    return false;
  }
  if (!found.length) { toast('Aucun examen trouvé. Essaie une capture plus nette.'); return false; }
  const existing = store.get().exams;
  const dup = (f) => existing.some((e) => e.date === f.date && e.name.toLowerCase() === String(f.name).toLowerCase());
  const keep = await modal(`
    <h3>${found.length} évaluation${found.length > 1 ? 's' : ''} trouvée${found.length > 1 ? 's' : ''}</h3>
    <p class="muted small">Décoche ce qui n’est pas un examen à suivre.</p>
    <div class="import-list">${found.map((f, i) => `
      <label class="import-row"><input type="checkbox" data-i="${i}" ${dup(f) ? '' : 'checked'}>
        <span class="grow"><b>${esc(f.name)}</b><br><span class="muted small">${esc(f.course || '')} · ${esc(f.date)}${f.weight ? ` · ${esc(f.weight)} %` : ''}${dup(f) ? ' · déjà là' : ''}</span></span></label>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-a="no">Annuler</button><button class="btn primary" data-a="ok">Ajouter</button></div>`,
  (m, close) => {
    m.querySelector('[data-a=no]').onclick = () => close(null);
    m.querySelector('[data-a=ok]').onclick = () => close([...m.querySelectorAll('[data-i]:checked')].map((c) => found[+c.dataset.i]));
  });
  if (!keep?.length) return false;
  store.update((d) => {
    for (const f of keep) d.exams.push({ id: store.uid(), name: String(f.name).slice(0, 80), course: String(f.course || '').slice(0, 60), date: f.date, weight: f.weight ?? '', targetGrade: '', grade: null, createdAt: Date.now() });
  });
  toast(`${keep.length} examen${keep.length > 1 ? 's' : ''} ajouté${keep.length > 1 ? 's' : ''}`);
  return true;
}

// ---------- 2) Rappels dans le calendrier (.ics) ----------
const pad = (n) => String(n).padStart(2, '0');
const icsDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => '\\' + m).replace(/\n/g, '\\n');

export function reminderPlan(exam, { days = store.settings().reminderDays || DEFAULT_DAYS, hour = store.settings().reminderHour || '18:00' } = {}) {
  const [h, mi] = hour.split(':').map(Number);
  const [y, mo, da] = exam.date.split('-').map(Number);
  const now = new Date();
  const out = [];
  for (const k of [...days].sort((a, b) => b - a)) {
    const start = new Date(y, mo - 1, da - k, h, mi);
    if (start > now) out.push({ start, k, kind: 'study' });
  }
  const morning = new Date(y, mo - 1, da, 7, 30);
  if (morning > now) out.push({ start: morning, k: 0, kind: 'exam' });
  return out;
}

export function buildICS(exams) {
  const app = location.href.split('#')[0];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bulle//Rappels//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Bulle · études'];
  const stamp = icsDate(new Date()).replace(/T.*/, 'T000000');
  for (const e of exams) {
    for (const r of reminderPlan(e)) {
      const end = new Date(r.start.getTime() + (r.kind === 'exam' ? 15 : 45) * 60000);
      const title = r.kind === 'exam' ? `🍀 Examen aujourd’hui : ${e.name}` : `📚 Étudier : ${e.name} (dans ${r.k} jour${r.k > 1 ? 's' : ''})`;
      const desc = r.kind === 'exam' ? 'Bonne chance ! Relis tes notes 10 minutes, pas plus.' : `Ouvre Bulle et fais au moins un bloc pour ${e.name}${e.course ? ` (${e.course})` : ''}. ${app}#/seance`;
      lines.push('BEGIN:VEVENT', `UID:bulle-${e.id}-${r.kind}-${r.k}@bulle`, `DTSTAMP:${stamp}`,
        `DTSTART:${icsDate(r.start)}`, `DTEND:${icsDate(end)}`, `SUMMARY:${icsEsc(title)}`, `DESCRIPTION:${icsEsc(desc)}`, `URL:${app}#/seance`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(title)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportCalendar() {
  const exams = upcomingExams();
  if (!exams.length) { toast('Ajoute d’abord un examen avec une date'); return false; }
  const n = exams.reduce((t, e) => t + reminderPlan(e).length, 0);
  if (!n) { toast('Tes examens sont trop proches pour des rappels'); return false; }
  const blob = new Blob([buildICS(exams)], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'bulle-rappels.ics';
  document.body.appendChild(a); a.click(); a.remove();
  store.update((d) => { d.settings.calendarExportedAt = Date.now(); });
  toast(`${n} rappels prêts : ouvre le fichier et ajoute-les à ton calendrier`);
  return true;
}

// ---------- 3) Rappel dans l'appli ----------
// L'examen le plus proche (7 jours ou moins) qu'on n'a pas encore rappelé aujourd'hui.
export function nudge() {
  const e = upcomingExams().find((x) => daysUntil(x.date) <= 7);
  if (!e) return null;
  const d = daysUntil(e.date);
  const sec = studiedSec(e.id);
  const when = d === 0 ? 'aujourd’hui' : d === 1 ? 'demain' : `dans ${d} jours`;
  return { exam: e, days: d, text: `${e.name} ${when}`, sub: sec ? `T’as étudié ${fmtDuration(sec)} pour cet examen.` : 'Pas encore étudié pour cet examen.' };
}

// Notification locale une fois par jour au plus, quand l'appli s'ouvre.
export function notifyIfDue() {
  const n = nudge();
  if (!n) return;
  const today = new Date().toISOString().slice(0, 10);
  if (store.settings().lastNudgeDay === today) return;
  store.update((d) => { d.settings.lastNudgeDay = today; });
  if (document.visibilityState === 'hidden') focus.notify(`📚 ${n.text}`, `${n.sub} Une séance de 25 min ?`);
}

export function settingsCard() {
  const s = store.settings();
  const days = s.reminderDays || DEFAULT_DAYS;
  return `
    <h2>Rappels d’examens</h2>
    <div class="card">
      <p class="muted small" style="margin-top:0">Les rappels vont dans le calendrier de ton téléphone : il te notifie même quand Bulle est fermée.</p>
      <label>Jours avant l’examen</label>
      <div class="chips" id="rm-days">${[21, 14, 10, 7, 5, 3, 2, 1].map((k) => `<span class="chip ${days.includes(k) ? 'active' : ''}" data-k="${k}">J-${k}</span>`).join('')}</div>
      <label for="rm-hour">Heure du rappel</label>
      <input id="rm-hour" type="time" value="${esc(s.reminderHour || '18:00')}">
      <button class="btn primary block" id="rm-export" style="margin-top:12px">📅 Ajouter mes rappels au calendrier</button>
      <p class="muted small">Si tu ajoutes ou changes un examen, refais-le : les rappels existants sont mis à jour, pas doublés.</p>
    </div>`;
}

export function bindSettings(el, rerender) {
  $$('#rm-days [data-k]', el).forEach((c) => c.onclick = () => {
    const k = +c.dataset.k;
    store.update((d) => {
      const cur = d.settings.reminderDays || [...DEFAULT_DAYS];
      d.settings.reminderDays = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    });
    rerender();
  });
  const h = $('#rm-hour', el);
  if (h) h.onchange = () => store.update((d) => { d.settings.reminderHour = h.value || '18:00'; });
  $('#rm-export', el)?.addEventListener('click', exportCalendar);
}
