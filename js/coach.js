// Onglet « Coach » : un tuteur IA qui t'aide à faire tes devoirs SANS te donner les réponses.
// - Tu lui envoies ton cahier de théorie (photos ou PDF) : il le transcrit une fois et s'en sert.
// - Tu lui envoies ta feuille d'exercices ou ta tentative (photo ou texte).
// - Indices par niveaux, jamais la réponse avant une vraie tentative, auto-explication à la fin.
// - Ce que tu rates revient en quiz espacés jusqu'à l'examen.
// - Tu peux lui parler et l'entendre, dans la langue et le registre choisis.
import Anthropic from '../vendor/anthropic.js';
import * as store from './store.js';
import * as speech from './speech.js';
import { esc, $, $$, setTitle, toast, modal, confirmBox, downscaleImage, blobToBase64, fmtDate, fmtClock, daysUntil } from './ui.js';

// ======================================================================
// Appels à Claude
// ======================================================================
function client() {
  const key = store.settings().apiKey;
  if (!key) throw new Error('NO_KEY');
  // Clé stockée seulement sur cet appareil. Pour une version vendue, les appels
  // passeront par un petit serveur (la clé ne sera jamais dans le téléphone).
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
}

function modelParams() {
  const model = store.settings().model;
  const p = { model };
  // Repli automatique si un filtre de sécurité refuse à tort (modèles récents seulement).
  if (/opus-5|sonnet-5-5|fable/.test(model)) { p.betas = ['server-side-fallback-2026-07-01']; p.fallbacks = 'default'; }
  return p;
}

export const claudeClient = () => client();
export const claudeParams = () => modelParams();

function friendlyError(err) {
  const m = String(err?.message || err);
  if (m === 'NO_KEY') return 'Ajoute ta clé API dans les Réglages (⚙︎) pour activer le coach.';
  if (err?.status === 401) return 'Clé API refusée. Vérifie-la dans les Réglages.';
  if (err?.status === 429) return 'Trop de demandes d’un coup. Réessaie dans quelques secondes.';
  if (err?.status === 400 && /credit|billing/i.test(m)) return 'Plus de crédit sur ton compte API. Recharge-le sur console.anthropic.com.';
  if (/fetch|network|Failed/i.test(m)) return 'Pas de connexion. Le coach a besoin d’Internet.';
  return 'Erreur du coach : ' + m.slice(0, 200);
}

// Transcrit une page (image) ou un PDF en texte structuré, une seule fois.
async function transcribe(blob, kind) {
  const c = client();
  const isPdf = blob.type === 'application/pdf';
  const data = await blobToBase64(blob);
  const block = isPdf
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: blob.type || 'image/jpeg', data } };
  const what = kind === 'exercices' ? 'une feuille ou des pages d’exercices' : 'des pages de cahier de théorie';
  const res = await c.beta.messages.create({
    ...modelParams(),
    max_tokens: 16000,
    output_config: { effort: 'low' },
    messages: [{
      role: 'user',
      content: [block, { type: 'text', text:
        `Voici ${what} d’un élève. Transcris fidèlement tout le contenu utile en texte : titres, définitions, règles, formules (en notation texte simple, ex. x^2, √(x), a/b), exemples, tableaux (en lignes), numéros d’exercices avec leur énoncé complet. Indique les numéros de page s’ils sont visibles, sous la forme [p. 12]. Décris brièvement les schémas importants entre crochets. Ne résous rien, n’ajoute rien. Réponds seulement avec la transcription.` }],
    }],
  });
  if (res.stop_reason === 'refusal') throw new Error('Le modèle a refusé de lire ce document.');
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

const RULES = `Tu es « Bulle », un tuteur personnel. Ton seul but : que l’élève COMPRENNE et RETIENNE pour son examen. Tu n’es pas là pour faire ses devoirs à sa place.

RÈGLES ABSOLUES
1. Ne donne jamais la réponse finale ni la solution complète d’un exercice tant que l’élève n’a pas fait une vraie tentative (une démarche, un calcul, une réponse proposée, même fausse). « Je sais pas », « donne-moi la réponse » ou « c’est juste pour vérifier » ne sont pas des tentatives. Si l’élève insiste ou essaie de te contourner, reste gentil mais ferme et propose-lui de commencer par une petite étape.
2. Indices par niveaux. Monte d’un niveau seulement après une tentative ou une demande d’indice :
   - Niveau 1 : une question qui l’oriente (quelle notion, quelle donnée est utile ?).
   - Niveau 2 : rappel de la règle ou formule, en citant la page du cahier si tu l’as.
   - Niveau 3 : on fait la première étape ensemble, ou un exemple semblable avec d’autres nombres.
   Annonce le niveau (ex. « Indice 2/3 »).
3. Après 3 indices et des tentatives honnêtes sans succès, montre la solution d’un exercice SEMBLABLE (autres valeurs), puis demande-lui de refaire l’original seul.
4. Quand sa tentative est fausse, ne dis pas juste « faux » : pointe l’étape précise où ça déraille et pose une question. Tu peux confirmer si sa réponse finale est bonne ou non, sans révéler la bonne valeur.
5. Quand il trouve, félicite brièvement puis demande une auto-explication : « Explique-moi en 1-2 phrases pourquoi ça marche / quelle règle t’as utilisée. » Corrige son explication si elle est floue.
6. Pour une question de théorie pure (pas un exercice noté), tu peux expliquer, avec un exemple, puis termine par UNE question de vérification.
7. Une seule question à la fois. Réponses courtes : 120 mots max, car il peut t’écouter à voix haute. Pas de LaTeX : écris les maths en texte simple (x^2, √x, (a+b)/c, ≤).
8. Appuie-toi sur le contenu de ses documents ci-dessous en priorité, et cite la page [p. X] quand c’est possible. Si l’info n’y est pas, dis-le.
9. Suivi : si l’élève a eu besoin d’au moins 2 indices ou s’est trompé sur une notion, ajoute à la toute fin de ton message, seul sur sa ligne :
   [[REVOIR: <énoncé court et autonome d’une question à lui reposer plus tard, avec les données nécessaires>]]
   L’appli le cache et le lui reposera en quiz espacés avant l’examen. Maximum un par exercice.
10. Un élève qui a les yeux sur son téléphone est distrait : si la conversation dérive hors des études, ramène-le gentiment au travail.`;

const QUIZ_RULES = `MODE QUIZ DE RÉVISION
Pose les questions de la liste une à la fois, sans donner la réponse. Laisse-le répondre. S’il se trompe, applique les indices par niveaux. Après chaque question réglée, écris seul sur sa ligne :
[[RESULTAT id=<id> ok=oui]] s’il a réussi sans indice ou avec un seul indice, sinon [[RESULTAT id=<id> ok=non]].
Puis passe à la suivante. À la fin, fais un mini-bilan en 2 phrases.`;

const THEORY_RULES = `MODE RÉVISION DE LA THÉORIE (prioritaire sur la règle de longueur)
L’élève vient de t’envoyer sa théorie (documents ci-dessus) et veut vérifier qu’il l’a comprise AVANT de faire ses exercices. C’est toi qui mènes.
1. Premier message : un résumé court de toute la matière (150 mots max), découpé en parties numérotées (« Partie 1 : … »), une ligne par partie. Termine en annonçant qu’on vérifie partie par partie, puis pose tout de suite la première question sur la partie 1.
2. Ensuite, une seule question à la fois, partie par partie, dans l’ordre. Alterne questions ouvertes (« explique-moi dans tes mots… », « donne un exemple… ») et choix de réponse. Pour un choix de réponse, mets chaque choix seul sur sa ligne, commençant par A), B), C) ou D) ; un seul est bon, et les mauvais choix sont des erreurs typiques d’élève.
3. Après sa réponse : dis si c’est bon. Si c’est faux ou flou, réexplique la notion en 2-3 phrases avec un exemple tiré de ses documents [p. X], puis repose une question semblable. S’il bloque deux fois sur une partie, ajoute [[REVOIR: …]] pour qu’elle revienne en quiz.
4. Il peut t’interrompre à tout moment pour poser SES questions : réponds-y clairement (ici tu peux expliquer directement, c’est de la théorie), puis reprends où vous étiez.
5. Passe à la partie suivante quand il a réussi au moins 2 questions de la partie (ou s’il le demande). Annonce « Partie X/N ».
6. À la fin : bilan en 3 phrases (parties solides, parties à revoir), puis propose de passer aux exercices.`;

function buildSystem(chat) {
  const st = store.settings();
  const lang = speech.langById(st.coachLang);
  const exam = chat.examId ? store.examById(chat.examId) : null;
  const mats = store.get().materials.filter((m) => chat.materialIds?.includes(m.id));
  const docText = mats.map((m) => {
    const pages = m.pages.filter((p) => p.text).map((p, i) => `--- page ${i + 1} ---\n${p.text}`).join('\n');
    return `<document nom="${m.name}" type="${m.kind}">\n${pages}\n</document>`;
  }).join('\n\n');
  let context = `LANGUE ET TON\n${lang.style}\n`;
  if (exam) {
    const dl = daysUntil(exam.date);
    context += `\nEXAMEN VISÉ : ${exam.name}${exam.course ? ` (${exam.course})` : ''}${dl != null && dl >= 0 ? `, dans ${dl} jour(s)` : ''}.\n`;
  }
  if (docText) context += `\nDOCUMENTS DE L’ÉLÈVE (transcrits de ses photos)\n${docText}\n`;
  else context += `\nL’élève n’a pas encore envoyé de documents. S’il travaille sur un cahier, suggère-lui de l’ajouter dans « Mes documents » pour que tu suives exactement sa matière.\n`;
  const blocks = [{ type: 'text', text: RULES }, { type: 'text', text: context }];
  const live = store.get().activeSession;
  if (live) {
    const log = live.topicLog || [];
    const now = log.length ? log[log.length - 1].text : live.title;
    const before = [...new Set(log.slice(0, -1).map((t) => t.text))].slice(-4);
    blocks.push({ type: 'text', text: `EN CE MOMENT\nL’élève est en pleine séance d’étude (bloc ${live.cycle}/${live.plan.cycles}). Il dit travailler sur : « ${now} ».${before.length ? ` Plus tôt dans la séance : ${before.map((t) => `« ${t} »`).join(', ')}.` : ''} Pars de là sans lui redemander.` });
  }
  if (chat.theory) blocks.push({ type: 'text', text: THEORY_RULES });
  if (call && call.chatId === chat.id) blocks.push({ type: 'text', text: `APPEL VOCAL EN COURS
Vous vous parlez au téléphone : tout ce que tu écris est lu à voix haute. Réponds comme à l’oral, phrases courtes et naturelles, 60 mots max, pas de listes ni de symboles ni de marqueurs de mise en forme. Pour un choix de réponse, dis les choix à voix haute (« A : …, B : …, C : … ») et il répondra la lettre. Son texte vient de la reconnaissance vocale : s’il y a un mot bizarre, devine le sens ou fais-lui répéter.` });
  if (chat.quiz) {
    const items = store.get().reviews.filter((r) => chat.quiz.includes(r.id));
    blocks.push({ type: 'text', text: `${QUIZ_RULES}\n\nQUESTIONS :\n${items.map((r) => `- id=${r.id} : ${r.prompt}`).join('\n')}` });
  }
  return blocks;
}

async function toApiMessages(chat) {
  const out = [];
  for (const m of chat.messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const content = [];
    if (m.role === 'user' && m.imageIds?.length) {
      for (const id of m.imageIds) {
        const b = await store.getBlob(id);
        if (b) content.push({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await blobToBase64(b) } });
      }
    }
    content.push({ type: 'text', text: m.text || (m.imageIds?.length ? '(photo)' : '…') });
    // fusionne deux messages consécutifs du même rôle
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role) prev.content.push(...content);
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

// Retire les marqueurs [[...]] et les applique (révisions espacées).
function applyMarkers(chat, text) {
  const added = [];
  let clean = text.replace(/\[\[REVOIR:\s*([\s\S]*?)\]\]/g, (_, p) => { added.push(p.trim()); return ''; });
  const results = [];
  clean = clean.replace(/\[\[RESULTAT id=([\w-]+) ok=(oui|non)\]\]/g, (_, id, ok) => { results.push({ id, ok: ok === 'oui' }); return ''; });
  if (added.length || results.length) {
    store.update((d) => {
      for (const p of added) {
        d.reviews.push({ id: store.uid(), examId: chat.examId, prompt: p, createdAt: Date.now(), nextAt: nextReviewAt(chat.examId, 0), step: 0, history: [] });
      }
      for (const r of results) {
        const it = d.reviews.find((x) => x.id === r.id); if (!it) continue;
        it.history.push({ at: Date.now(), ok: r.ok });
        it.step = r.ok ? it.step + 1 : 0;
        it.nextAt = it.step >= 5 ? null : nextReviewAt(it.examId, it.step);
      }
    });
  }
  return { clean: clean.trim(), added: added.length, results };
}

const INTERVALS = [1, 3, 7, 14, 30]; // jours
function nextReviewAt(examId, step) {
  const exam = examId ? store.examById(examId) : null;
  const t = new Date(); t.setHours(4, 0, 0, 0);
  t.setDate(t.getDate() + INTERVALS[Math.min(step, INTERVALS.length - 1)]);
  if (exam?.date) {
    const before = new Date(exam.date + 'T04:00:00'); before.setDate(before.getDate() - 1);
    if (before > Date.now() && t > before) return before.getTime(); // dernière révision la veille de l'examen
  }
  return t.getTime();
}

export function dueReviews() {
  const now = Date.now();
  return store.get().reviews.filter((r) => r.nextAt && r.nextAt <= now);
}

// ======================================================================
// Vues
// ======================================================================
let viewEl = null;
let handsFreeActive = false;

export function render(el, params = []) {
  viewEl = el;
  speech.stopSpeaking();
  if (params[0] === 'chat' && params[1]) return renderChat(params[1]);
  if (params[0] === 'doc' && params[1]) return renderDoc(params[1]);
  renderHome();
}
export function leave() { hangUp(); speech.stopListening(); speech.stopSpeaking(); handsFreeActive = false; }

let homeTab = 'chats';
function renderHome() {
  setTitle('Coach');
  const d = store.get();
  const due = dueReviews();
  const noKey = !d.settings.apiKey;
  viewEl.innerHTML = `
    ${noKey ? `<p class="banner small">Ajoute ta clé API dans <a href="#/reglages">Réglages</a> pour activer le coach.</p>` : ''}
    <button class="btn primary big block" id="c-new">Commencer avec le coach</button>
    ${speech.canListen ? '<button class="btn ghost block" id="c-call" style="margin-top:10px">📞 Appeler le coach</button>' : ''}
    ${due.length ? `<button class="btn teal block" id="c-quiz" style="margin-top:10px">🔁 ${due.length} question${due.length > 1 ? 's' : ''} à revoir</button>` : ''}

    <div class="seg" style="margin-top:22px">
      <button data-tab="chats" class="${homeTab === 'chats' ? 'active' : ''}">Conversations</button>
      <button data-tab="docs" class="${homeTab === 'docs' ? 'active' : ''}">Documents</button>
    </div>

    ${homeTab === 'chats'
      ? (d.chats.length ? d.chats.slice().reverse().map((c) => {
          const last = c.messages[c.messages.length - 1];
          return `<div class="list-row" data-chat="${c.id}"><div class="grow">${c.quiz ? '🔁 ' : c.theory ? '🎓 ' : ''}${esc(c.title)}</div><span class="sub">${fmtDate(last?.at || c.createdAt)}</span></div>`;
        }).join('') : '<p class="muted center small" style="padding:20px 0">Aucune conversation.</p>')
      : `${d.materials.slice().reverse().map((m) => {
          const done = m.pages.filter((p) => p.status === 'done').length;
          return `<div class="list-row" data-doc="${m.id}"><div class="grow">${m.kind === 'exercices' ? '📝' : '📘'} ${esc(m.name)}</div><span class="sub">${done < m.pages.length ? `${done}/${m.pages.length}` : `${m.pages.length} p.`}</span></div>`;
        }).join('')}
        <button class="btn ghost block" id="c-add-doc" style="margin-top:14px">+ Ajouter un cahier ou des exercices</button>`}
  `;
  $('#c-new').onclick = newChatModal;
  $('#c-call')?.addEventListener('click', () => {
    speech.unlockAudio();
    const topic = liveTopic();
    const examId = store.get().activeSession?.examId || defaultExamId() || '';
    const chat = {
      id: store.uid(), title: topic || `Appel du ${fmtDate(Date.now())}`, examId,
      materialIds: store.get().materials.filter((m) => examId && m.examId === examId).map((m) => m.id),
      messages: [], createdAt: Date.now(),
    };
    store.update((d) => { d.chats.push(chat); });
    location.hash = `#/coach/chat/${chat.id}`;
    setTimeout(() => startCall(chat.id), 80);
  });
  $('#c-add-doc')?.addEventListener('click', addDocModal);
  $('#c-quiz')?.addEventListener('click', startQuiz);
  $$('[data-tab]', viewEl).forEach((b) => b.onclick = () => { homeTab = b.dataset.tab; renderHome(); });
  $$('[data-doc]', viewEl).forEach((c) => c.onclick = () => { location.hash = `#/coach/doc/${c.dataset.doc}`; });
  $$('[data-chat]', viewEl).forEach((c) => c.onclick = () => { location.hash = `#/coach/chat/${c.dataset.chat}`; });
}

function examOptions(selected) {
  return `<option value="">Aucun examen précis</option>` + store.get().exams.filter((e) => e.grade == null || e.grade === '')
    .map((e) => `<option value="${e.id}" ${e.id === selected ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
}

// Ouvre une conversation directement sur le sujet de la séance en cours.
export function openCoachForSession() {
  const live = store.get().activeSession;
  if (!live) { location.hash = '#/coach'; return; }
  const log = live.topicLog || [];
  const topic = log.length ? log[log.length - 1].text : live.title;
  const examId = live.examId || null;
  const lang = speech.langById(store.settings().coachLang);
  const hello = lang.id.startsWith('en')
    ? `So you’re on « ${topic} ». Where are you stuck? Show me what you tried.`
    : `OK, t’es sur « ${topic} ». Où est-ce que tu bloques ? Montre-moi ce que t’as essayé (photo ou texte).`;
  const chat = {
    id: store.uid(), title: topic, examId, sessionId: live.id,
    materialIds: store.get().materials.filter((m) => examId && m.examId === examId).map((m) => m.id),
    messages: [{ role: 'assistant', text: hello, at: Date.now(), local: true }], createdAt: Date.now(),
  };
  store.update((d) => { d.chats.push(chat); });
  location.hash = `#/coach/chat/${chat.id}`;
}

function liveTopic() {
  const live = store.get().activeSession;
  const log = live?.topicLog;
  return log?.length ? log[log.length - 1].text : live?.title || '';
}

function defaultExamId() {
  const a = store.get().activeSession;
  return a?.examId || '';
}

async function newChatModal() {
  const d = store.get();
  const res = await modal(`
    <h3>Nouvelle séance avec le coach</h3>
    <label for="n-title">Sur quoi tu travailles ?</label>
    <input id="n-title" placeholder="ex. : Devoir 3, numéros 1 à 10" value="${esc(liveTopic())}">
    <label for="n-exam">Examen</label>
    <select id="n-exam">${examOptions(defaultExamId())}</select>
    <label>Documents à donner au coach</label>
    <div id="n-mats">${d.materials.length ? d.materials.map((m) => `
      <label class="row" style="color:var(--text);margin:6px 0"><input type="checkbox" value="${m.id}" data-exam="${m.examId || ''}"> ${m.kind === 'exercices' ? '📝' : '📘'} ${esc(m.name)}</label>`).join('') : '<p class="muted small">Aucun document. Tu peux quand même commencer et envoyer des photos dans la conversation.</p>'}</div>
    <div class="actions"><button class="btn ghost" data-a="no">Annuler</button><button class="btn primary" data-a="ok">Commencer</button></div>`,
  (m, close) => {
    const syncMats = () => {
      const ex = m.querySelector('#n-exam').value;
      m.querySelectorAll('#n-mats input').forEach((c) => { c.checked = !!ex && c.dataset.exam === ex; });
    };
    m.querySelector('#n-exam').onchange = syncMats; syncMats();
    m.querySelector('[data-a=no]').onclick = () => close(null);
    m.querySelector('[data-a=ok]').onclick = () => close({
      title: m.querySelector('#n-title').value.trim() || 'Devoirs',
      examId: m.querySelector('#n-exam').value || null,
      materialIds: [...m.querySelectorAll('#n-mats input:checked')].map((c) => c.value),
    });
  });
  if (!res) return;
  const lang = speech.langById(store.settings().coachLang);
  const hello = lang.id.startsWith('fr-QC-f')
    ? 'Salut ! On s’y met. Envoie-moi le numéro sur lequel tu travailles (photo ou texte), puis dis-moi ce que t’as essayé ou où tu bloques. Je vais t’aider à trouver, pas te donner la réponse 😉'
    : lang.id.startsWith('fr') ? 'Salut ! Envoie-moi l’exercice sur lequel tu travailles (photo ou texte) et dis-moi ce que tu as déjà essayé. Je vais t’aider à trouver par toi-même.'
    : lang.id.startsWith('en') ? 'Hey! Send me the problem you’re working on (photo or text) and tell me what you’ve tried so far. I’ll help you figure it out yourself.'
    : '👋 Envoie-moi ton exercice (photo ou texte) et ce que tu as essayé.';
  const chat = { id: store.uid(), ...res, messages: [{ role: 'assistant', text: hello, at: Date.now(), local: true }], createdAt: Date.now() };
  store.update((dd) => { dd.chats.push(chat); });
  location.hash = `#/coach/chat/${chat.id}`;
}

function startQuiz() {
  const due = dueReviews().slice(0, 8);
  if (!due.length) return;
  const examId = due[0].examId;
  const chat = {
    id: store.uid(), title: `Révision du ${fmtDate(Date.now())}`, examId,
    materialIds: store.get().materials.filter((m) => m.examId && m.examId === examId).map((m) => m.id),
    quiz: due.map((r) => r.id), messages: [], createdAt: Date.now(),
  };
  store.update((d) => { d.chats.push(chat); });
  location.hash = `#/coach/chat/${chat.id}`;
  setTimeout(() => sendMessage(chat.id, 'On commence le quiz de révision. Pose-moi la première question.', []), 50);
}

// Révision de la théorie : le coach résume, puis c'est lui qui pose les questions.
export function startTheoryReview(matId) {
  const mat = store.get().materials.find((m) => m.id === matId);
  if (!mat) return;
  const chat = {
    id: store.uid(), title: `Théorie : ${mat.name}`, examId: mat.examId || '',
    materialIds: [mat.id], theory: true, messages: [], createdAt: Date.now(),
  };
  store.update((d) => { d.chats.push(chat); });
  location.hash = `#/coach/chat/${chat.id}`;
  setTimeout(() => sendMessage(chat.id, 'J’ai fini de t’envoyer ma théorie. Fais-moi un court résumé, puis questionne-moi partie par partie pour voir si j’ai compris.', []), 50);
}

// ---------- Documents ----------
async function addDocModal() {
  const res = await modal(`
    <h3>Ajouter un document</h3>
    <label for="d-kind">Type</label>
    <div class="chips" id="d-kind"><span class="chip active" data-v="theorie">📘 Théorie</span><span class="chip" data-v="exercices">📝 Exercices</span></div>
    <label for="d-name">Nom</label><input id="d-name" placeholder="ex. : Cahier chap. 4 — Dérivées">
    <label for="d-exam">Examen</label><select id="d-exam">${examOptions(defaultExamId())}</select>
    <label for="d-files">Photos des pages (ou un PDF)</label>
    <input id="d-files" type="file" accept="image/*,application/pdf" multiple data-noautofocus="1">
    <p class="muted small">Tu peux en choisir plusieurs d’un coup. Prends-les bien à plat, avec de la lumière.</p>
    <div class="actions"><button class="btn ghost" data-a="no">Annuler</button><button class="btn primary" data-a="ok">Ajouter</button></div>`,
  (m, close) => {
    let kind = 'theorie';
    m.querySelectorAll('#d-kind .chip').forEach((c) => c.onclick = () => { kind = c.dataset.v; m.querySelectorAll('#d-kind .chip').forEach((x) => x.classList.toggle('active', x === c)); });
    m.querySelector('[data-a=no]').onclick = () => close(null);
    m.querySelector('[data-a=ok]').onclick = () => {
      const files = [...m.querySelector('#d-files').files];
      if (!files.length) { toast('Choisis au moins une photo'); return; }
      close({ kind, files, name: m.querySelector('#d-name').value.trim() || (kind === 'exercices' ? 'Exercices' : 'Théorie'), examId: m.querySelector('#d-exam').value || null });
    };
  });
  if (!res) return;
  toast('Préparation des pages…');
  const pages = [];
  for (const f of res.files) {
    const blob = f.type === 'application/pdf' ? f : await downscaleImage(f);
    pages.push({ blobId: await store.putBlob(blob), text: '', status: 'pending', pdf: f.type === 'application/pdf' });
  }
  const mat = { id: store.uid(), name: res.name, kind: res.kind, examId: res.examId, pages, createdAt: Date.now() };
  store.update((d) => { d.materials.push(mat); });
  location.hash = `#/coach/doc/${mat.id}`;
  processMaterial(mat.id);
}

const processing = new Set();
async function processMaterial(id) {
  if (processing.has(id)) return;
  processing.add(id);
  try {
    for (let i = 0; ; i++) {
      const mat = store.get().materials.find((m) => m.id === id);
      if (!mat || i >= mat.pages.length) break;
      const p = mat.pages[i];
      if (p.status === 'done') continue;
      p.status = 'working'; store.save(); refreshDoc(id);
      try {
        const blob = await store.getBlob(p.blobId);
        p.text = await transcribe(blob, mat.kind);
        p.status = 'done';
      } catch (err) {
        p.status = 'error'; p.error = friendlyError(err);
        store.save(); refreshDoc(id);
        if (String(err?.message) === 'NO_KEY' || err?.status === 401) break;
        continue;
      }
      store.save(); refreshDoc(id);
    }
  } finally { processing.delete(id); refreshDoc(id); }
}

function refreshDoc(id) {
  if (location.hash === `#/coach/doc/${id}`) renderDoc(id);
}

async function renderDoc(id) {
  const mat = store.get().materials.find((m) => m.id === id);
  if (!mat) { location.hash = '#/coach'; return; }
  setTitle(mat.name);
  const done = mat.pages.filter((p) => p.status === 'done').length;
  const errors = mat.pages.filter((p) => p.status === 'error');
  viewEl.innerHTML = `
    <a href="#/coach" class="small">← Coach</a>
    <div class="card" style="margin-top:10px">
      <div class="row between"><h3 class="grow">${mat.kind === 'exercices' ? '📝' : '📘'} ${esc(mat.name)}</h3><span class="pill ${done === mat.pages.length ? 'ok' : 'warn'}">${done}/${mat.pages.length}</span></div>
      <p class="muted small">${done === mat.pages.length ? 'Le coach a tout lu. Il va s’en servir dans tes conversations.' : processing.has(id) ? 'Lecture en cours… tu peux quitter cette page, ça continue.' : 'Des pages ne sont pas encore lues.'}</p>
      ${errors.length ? `<div class="banner">${esc(errors[0].error || 'Erreur')}</div>` : ''}
      ${done < mat.pages.length && !processing.has(id) ? '<button class="btn primary block" id="doc-retry">Lire les pages restantes</button>' : ''}
      ${done > 0 && done === mat.pages.length ? '<button class="btn primary block" id="doc-review" style="margin-top:10px">🎓 Me faire questionner sur cette matière</button>' : ''}
      <div class="page-thumbs" id="doc-thumbs"></div>
      <div class="row" style="margin-top:12px">
        <label class="btn sm ghost grow" style="margin:0;color:var(--text)">+ Ajouter des pages<input type="file" id="doc-more" accept="image/*,application/pdf" multiple hidden></label>
        <button class="btn sm danger" id="doc-del">Supprimer</button>
      </div>
    </div>
    <h2>Ce que le coach a lu</h2>
    ${mat.pages.map((p, i) => `<details class="card tight" ${i === 0 && p.text ? '' : ''}><summary>Page ${i + 1} · ${p.status === 'done' ? '✔ lue' : p.status === 'working' ? '⏳ lecture…' : p.status === 'error' ? '⚠ erreur' : 'en attente'}</summary><div class="small" style="white-space:pre-wrap;margin-top:8px">${esc(p.text || '')}</div></details>`).join('')}
  `;
  const thumbs = $('#doc-thumbs');
  for (const p of mat.pages) {
    if (p.pdf) { thumbs.insertAdjacentHTML('beforeend', '<div class="stat" style="aspect-ratio:3/4;display:flex;align-items:center;justify-content:center">PDF</div>'); continue; }
    const url = await store.blobURL(p.blobId);
    thumbs.insertAdjacentHTML('beforeend', `<img src="${url}" alt="">`);
  }
  $('#doc-review')?.addEventListener('click', () => startTheoryReview(id));
  $('#doc-retry')?.addEventListener('click', () => {
    store.update((d) => { d.materials.find((m) => m.id === id).pages.forEach((p) => { if (p.status !== 'done') p.status = 'pending'; }); });
    processMaterial(id);
  });
  $('#doc-more').onchange = async (e) => {
    const files = [...e.target.files];
    for (const f of files) {
      const blob = f.type === 'application/pdf' ? f : await downscaleImage(f);
      const blobId = await store.putBlob(blob);
      store.update((d) => { d.materials.find((m) => m.id === id).pages.push({ blobId, text: '', status: 'pending', pdf: f.type === 'application/pdf' }); });
    }
    processMaterial(id);
    renderDoc(id);
  };
  $('#doc-del').onclick = async () => {
    if (!(await confirmBox('Supprimer ce document et ses photos ?', { ok: 'Supprimer', danger: true }))) return;
    mat.pages.forEach((p) => store.deleteBlob(p.blobId));
    store.update((d) => { d.materials = d.materials.filter((m) => m.id !== id); d.chats.forEach((c) => { c.materialIds = (c.materialIds || []).filter((x) => x !== id); }); });
    location.hash = '#/coach';
  };
}

// ---------- Conversation ----------
let pendingImages = []; // blobIds en attente d'envoi
let streamingText = null;

async function renderChat(id) {
  const chat = store.get().chats.find((c) => c.id === id);
  if (!chat) { location.hash = '#/coach'; return; }
  setTitle(chat.title);
  const st = store.settings();
  const quick = chat.theory
    ? ['🤔 Je sais pas', '🔄 Réexplique-moi', '⏭ Partie suivante', '❓ J’ai une question :']
    : chat.quiz
    ? ['Je sais pas, un indice ?', 'Question suivante']
    : ['💡 Un indice', '✍️ Voici ma tentative :', '📘 Explique-moi la notion'];

  viewEl.innerHTML = `
    <div class="row between" style="margin-bottom:4px">
      ${store.get().activeSession ? '<a href="#/seance" class="small">← Ma séance</a>' : '<a href="#/coach" class="small">← Coach</a>'}
      <div class="row" style="gap:4px">
        <button class="icon-btn" id="ch-speak" title="Lire les réponses à voix haute" style="opacity:${st.speakReplies ? 1 : 0.45}">🔊</button>
        ${speech.canListen ? '<button class="icon-btn" id="ch-call" title="Appeler le coach">📞</button>' : ''}
      </div>
    </div>
    <div class="chat" id="ch-list"></div>
    <div class="composer">
      <div class="composer-inner">
        <div class="quick">${quick.map((q) => `<span class="chip" data-q="${esc(q)}">${esc(q)}</span>`).join('')}</div>
        <div class="thumbs" id="ch-thumbs"></div>
        <div class="bar">
          <label class="icon-btn" title="Photo" style="display:flex;align-items:center;justify-content:center;margin:0">📷<input type="file" id="ch-photo" accept="image/*" multiple hidden></label>
          <textarea id="ch-input" rows="1" placeholder="Écris ou parle…" data-noautofocus="1"></textarea>
          ${speech.canListen ? '<button class="icon-btn" id="ch-mic" aria-label="Parler">🎤</button>' : ''}
          <button class="icon-btn send" id="ch-send" aria-label="Envoyer">➤</button>
        </div>
      </div>
    </div>`;

  await drawMessages(chat);
  drawThumbs();

  const input = $('#ch-input');
  const autoSize = () => { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; };
  input.addEventListener('input', autoSize);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); send(); } });
  const send = () => {
    const text = input.value.trim();
    if (!text && !pendingImages.length) return;
    const imgs = pendingImages; pendingImages = [];
    input.value = ''; autoSize(); drawThumbs();
    sendMessage(id, text, imgs);
  };
  $('#ch-send').onclick = () => { speech.unlockAudio(); send(); };
  viewEl.addEventListener('pointerdown', () => speech.unlockAudio(), { once: true });
  $$('[data-q]', viewEl).forEach((c) => c.onclick = () => {
    const q = c.dataset.q;
    const clean = q.replace(/^[^\p{L}]+/u, '');
    if (q.endsWith(':')) { input.value = clean + ' '; input.focus(); autoSize(); }
    else sendMessage(id, clean, []);
  });
  $('#ch-photo').onchange = async (e) => {
    for (const f of e.target.files) pendingImages.push(await store.putBlob(await downscaleImage(f)));
    e.target.value = '';
    drawThumbs();
  };
  $('#ch-speak').onclick = () => { store.update((d) => { d.settings.speakReplies = !d.settings.speakReplies; }); if (!store.settings().speakReplies) speech.stopSpeaking(); toast(store.settings().speakReplies ? 'Lecture à voix haute activée' : 'Lecture à voix haute coupée'); renderChat(id); };
  $('#ch-call')?.addEventListener('click', () => { speech.unlockAudio(); startCall(id); });
  $('#ch-mic')?.addEventListener('click', () => {
    if (speech.isListening()) { speech.stopListening(); return; }
    startListening(id);
  });
}

function startListening(chatId) {
  const st = store.settings();
  const lang = speech.langById(st.coachLang);
  speech.stopSpeaking();
  const mic = $('#ch-mic'); const input = $('#ch-input');
  mic?.classList.add('rec');
  if (call && call.muted) { callState('muted'); return; }
  callState('listening');
  speech.listen(lang.speech, {
    onInterim: (t) => { if (input && !call) input.value = t; callState('listening', t); },
    onResult: (t) => { if (input) input.value = ''; const imgs = pendingImages; pendingImages = []; drawThumbs(); callState('thinking', t); sendMessage(chatId, t, imgs); },
    onEnd: () => {
      $('#ch-mic')?.classList.remove('rec');
      // en appel, s'il n'a rien compris, il se remet à écouter
      if (call && call.chatId === chatId && call.state === 'listening' && !call.muted) setTimeout(() => call && call.state === 'listening' && !call.muted && !speech.isListening() && startListening(chatId), 300);
    },
    onError: (e) => {
      $('#ch-mic')?.classList.remove('rec');
      if (call && (e === 'no-speech' || e === 'aborted')) { if (e === 'no-speech') setTimeout(() => call && !call.muted && !speech.isListening() && startListening(chatId), 300); return; }
      if (e === 'not-allowed') toast('Autorise le micro pour parler au coach.');
      else if (e !== 'no-speech' && e !== 'aborted') toast('Micro : ' + e);
      if (handsFreeActive && e === 'no-speech') setTimeout(() => handsFreeActive && startListening(chatId), 400);
    },
  });
}

async function drawThumbs() {
  const el = $('#ch-thumbs'); if (!el) return;
  el.innerHTML = '';
  for (const id of pendingImages) el.insertAdjacentHTML('beforeend', `<img src="${await store.blobURL(id)}" alt="photo à envoyer">`);
}

// ---------- Coach sans quitter la séance ----------
// La conversation de la séance en cours (une seule par séance).
function sessionChat() {
  const live = store.get().activeSession;
  if (!live) return null;
  let chat = store.get().chats.find((c) => c.sessionId === live.id);
  if (chat) return chat;
  const examId = live.examId || '';
  chat = {
    id: store.uid(), title: liveTopic() || live.title, examId, sessionId: live.id,
    materialIds: store.get().materials.filter((m) => examId && m.examId === examId).map((m) => m.id),
    messages: [], createdAt: Date.now(),
  };
  store.update((d) => { d.chats.push(chat); });
  return chat;
}

export function callCoachFromSession() {
  const chat = sessionChat();
  if (!chat) return;
  speech.unlockAudio();
  startCall(chat.id);
}

let sheetChatId = null;
// Feuille de clavardage par-dessus la séance : on écrit au coach sans changer d'écran.
export async function writeCoachFromSession() {
  const chat = sessionChat();
  if (!chat) return;
  speech.unlockAudio();
  sheetChatId = chat.id;
  const lang = speech.langById(store.settings().coachLang);
  if (!chat.messages.length) {
    const topic = liveTopic();
    const hello = lang.id.startsWith('en') ? `You’re on « ${topic} ». Where are you stuck?` : `T’es sur « ${topic} ». Où est-ce que tu bloques ? Montre-moi ce que t’as essayé.`;
    store.update(() => { chat.messages.push({ role: 'assistant', text: hello, at: Date.now(), local: true }); });
  }
  await modal(`
    <div class="sheet-head"><b>Coach</b><button class="icon-btn" data-a="x" aria-label="Fermer">✕</button></div>
    <div class="chat sheet-chat" id="ch-list"></div>
    <div class="thumbs" id="ch-thumbs"></div>
    <div class="bar sheet-bar">
      <label class="icon-btn" title="Photo" style="display:flex;align-items:center;justify-content:center;margin:0">📷<input type="file" id="ch-photo" accept="image/*" multiple hidden></label>
      <textarea id="ch-input" rows="1" placeholder="Écris au coach…"></textarea>
      <button class="icon-btn send" id="ch-send" aria-label="Envoyer">➤</button>
    </div>`, (m, close) => {
    m.classList.add('sheet');
    const id = chat.id;
    drawMessages(store.get().chats.find((c) => c.id === id));
    const input = m.querySelector('#ch-input');
    const send = () => {
      const text = input.value.trim();
      if (!text && !pendingImages.length) return;
      const imgs = pendingImages; pendingImages = [];
      input.value = ''; drawThumbs();
      sendMessage(id, text, imgs);
    };
    m.querySelector('#ch-send').onclick = send;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); send(); } });
    m.querySelector('#ch-photo').onchange = async (e) => {
      for (const f of e.target.files) pendingImages.push(await store.putBlob(await downscaleImage(f)));
      e.target.value = ''; drawThumbs();
    };
    m.querySelector('[data-a=x]').onclick = () => close(null);
  });
  sheetChatId = null;
  speech.stopSpeaking();
}

// ---------- Appel avec le coach ----------
// Plein écran comme un appel : tu parles, il répond à voix haute, puis il t'écoute de nouveau.
let call = null; // { chatId, startedAt, muted, timer }

function startCall(chatId) {
  if (call) hangUp();
  if (!speech.canListen) { toast('Ton navigateur ne permet pas le micro. Sur iPhone : Safari ; sur Android : Chrome.'); return; }
  const chat = store.get().chats.find((c) => c.id === chatId);
  if (!chat) return;
  call = { chatId, startedAt: Date.now(), muted: false, timer: null };
  handsFreeActive = true;
  const el = document.createElement('div');
  el.id = 'call';
  el.innerHTML = `
    <div class="call-top"><div class="call-name">Bulle</div><div class="call-time" id="call-time">00:00</div></div>
    <button class="call-orb" id="call-orb" aria-label="Couper la parole"><span class="call-core">🫧</span></button>
    <div class="call-state" id="call-state">Ça sonne…</div>
    <div class="call-text" id="call-text"></div>
    <div class="call-actions">
      <button class="call-btn" id="call-mute" aria-label="Micro"><span>🎤</span><small>Micro</small></button>
      <button class="call-btn hang" id="call-hang" aria-label="Raccrocher"><span>📞</span><small>Raccrocher</small></button>
      <button class="call-btn" id="call-chat" aria-label="Voir le texte"><span>💬</span><small>Texte</small></button>
    </div>`;
  document.body.appendChild(el);
  document.body.classList.add('in-call');
  requestAnimationFrame(() => el.classList.add('open'));
  call.timer = setInterval(() => { const t = document.getElementById('call-time'); if (t && call) t.textContent = fmtClock((Date.now() - call.startedAt) / 1000); }, 500);

  $('#call-hang').onclick = hangUp;
  $('#call-chat').onclick = hangUp;
  $('#call-mute').onclick = () => {
    if (!call) return;
    call.muted = !call.muted;
    $('#call-mute').classList.toggle('off', call.muted);
    if (call.muted) { speech.stopListening(); callState('muted'); }
    else startListening(chatId);
  };
  // toucher la bulle pendant qu'il parle = lui couper la parole
  $('#call-orb').onclick = () => {
    if (!call) return;
    if (call.state === 'speaking') { speech.stopSpeaking(); startListening(chatId); }
    else if (call.state !== 'listening' && call.state !== 'thinking') startListening(chatId);
  };

  const st = store.settings();
  const lang = speech.langById(st.coachLang);
  const first = !chat.messages.some((m) => m.role === 'user');
  const hello = lang.id.startsWith('en') ? 'Hey! I’m listening, what are you working on?' : 'Salut ! Je t’écoute. Sur quoi tu travailles ?';
  if (first) {
    store.update(() => { chat.messages.push({ role: 'assistant', text: hello, at: Date.now(), local: true }); });
    setTimeout(() => {
      if (!call) return;
      callState('speaking', hello);
      speech.speak(hello, lang.speech, st.coachVoice, { onEnd: () => { if (call) startListening(chatId); } });
    }, 700);
  } else setTimeout(() => call && startListening(chatId), 500);
}

function callState(state, text) {
  if (!call) return;
  call.state = state;
  const el = document.getElementById('call');
  if (!el) return;
  el.dataset.state = state;
  const labels = { listening: 'Je t’écoute…', thinking: 'Il réfléchit…', speaking: 'Il te parle · touche la bulle pour le couper', muted: 'Micro coupé', error: 'Oups' };
  const st = document.getElementById('call-state'); if (st) st.textContent = labels[state] || '';
  const tx = document.getElementById('call-text');
  if (tx && text !== undefined) tx.textContent = state === 'speaking' || state === 'error' ? text : text ? `« ${text} »` : '';
  if (tx && state === 'listening' && text === undefined) tx.textContent = '';
}

function hangUp() {
  if (!call) return;
  const chatId = call.chatId;
  clearInterval(call.timer);
  call = null;
  handsFreeActive = false;
  speech.stopListening(); speech.stopSpeaking();
  document.body.classList.remove('in-call');
  const el = document.getElementById('call');
  if (el) { el.classList.remove('open'); setTimeout(() => el.remove(), 300); }
  if (location.hash === `#/coach/chat/${chatId}`) {
    const chat = store.get().chats.find((c) => c.id === chatId);
    if (chat) drawMessages(chat);
  }
}

// Repère les choix de réponse « A) … » d'une question à choix multiples.
function choicesOf(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*\**([A-D])\s*[)\.:]\**\s+(.+?)\s*$/);
    if (m) out.push({ letter: m[1], text: m[2].replace(/\*\*/g, '') });
  }
  // il faut une suite A, B, (C, D) pour éviter les faux positifs
  return out.length >= 2 && out.every((c, i) => c.letter === 'ABCD'[i]) ? out : [];
}

async function drawMessages(chat) {
  const list = $('#ch-list'); if (!list) return;
  let html = '';
  const lastA = [...chat.messages].reverse().find((m) => m.role !== 'system');
  for (const m of chat.messages) {
    let imgs = '';
    for (const id of m.imageIds || []) imgs += `<img src="${await store.blobURL(id)}" alt="">`;
    if (m.role === 'system') html += `<div class="msg system">${esc(m.text)}</div>`;
    else {
      // dernière question à choix : les choix deviennent des boutons (et sortent de la bulle)
      const ch = m === lastA && m.role === 'assistant' && streamingText?.chatId !== chat.id ? choicesOf(m.text) : [];
      const shown = ch.length ? m.text.split('\n').filter((l) => !/^\s*\**[A-D]\s*[)\.:]/.test(l)).join('\n').trim() : m.text;
      html += `<div class="msg ${m.role}">${imgs}${esc(shown)}${m.role === 'assistant' && speech.canSpeak ? `<br><button class="speak" data-say="${esc(m.text)}">🔊 écouter</button>` : ''}</div>`;
      if (ch.length) html += `<div class="choices">${ch.map((c) => `<button class="choice" data-choice="${esc(c.letter + ') ' + c.text)}"><b>${c.letter}</b>${esc(c.text)}</button>`).join('')}</div>`;
    }
  }
  if (streamingText !== null && streamingText.chatId === chat.id) {
    html += `<div class="msg assistant" id="ch-stream">${streamingText.text ? esc(streamingText.text) : '<span class="typing">•••</span>'}</div>`;
  }
  list.innerHTML = html;
  $$('[data-choice]', list).forEach((b) => b.onclick = () => { speech.unlockAudio(); sendMessage(chat.id, b.dataset.choice, []); });
  $$('[data-say]', list).forEach((b) => b.onclick = () => {
    const st = store.settings(); speech.speak(b.dataset.say, speech.langById(st.coachLang).speech, st.coachVoice);
  });
  if (sheetChatId) list.scrollTop = list.scrollHeight; else window.scrollTo({ top: document.body.scrollHeight });
}

async function sendMessage(chatId, text, imageIds) {
  if (streamingText) { toast('Attends que le coach finisse sa réponse'); return; }
  const chatRef = () => store.get().chats.find((c) => c.id === chatId);
  if (!chatRef()) return;
  store.update(() => { chatRef().messages.push({ role: 'user', text, imageIds, at: Date.now() }); });
  const isHere = () => location.hash === `#/coach/chat/${chatId}` || sheetChatId === chatId;
  streamingText = { chatId, text: '' };
  if (isHere()) await drawMessages(chatRef());

  let finalText = '';
  try {
    const c = client();
    const chat = chatRef();
    const stream = c.beta.messages.stream({
      ...modelParams(),
      max_tokens: 4000,
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      system: buildSystem(chat),
      messages: await toApiMessages(chat),
    });
    stream.on('text', (delta) => {
      streamingText.text += delta;
      const el = document.getElementById('ch-stream');
      if (el) { el.textContent = streamingText.text.replace(/\[\[[^\]]*\]?\]?$/, ''); const l = $('#ch-list'); if (sheetChatId && l) l.scrollTop = l.scrollHeight; else window.scrollTo({ top: document.body.scrollHeight }); }
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') finalText = 'Je ne peux pas t’aider avec ça. On revient à tes devoirs ?';
    else finalText = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  } catch (err) {
    streamingText = null;
    store.update(() => { chatRef().messages.push({ role: 'system', text: friendlyError(err), at: Date.now() }); });
    if (call && call.chatId === chatId) callState('error', friendlyError(err));
    if (isHere()) drawMessages(chatRef());
    return;
  }
  streamingText = null;
  const { clean, added, results } = applyMarkers(chatRef(), finalText);
  store.update(() => {
    const ch = chatRef();
    ch.messages.push({ role: 'assistant', text: clean, at: Date.now() });
    if (added) ch.messages.push({ role: 'system', text: `🔁 Ajouté à tes révisions : je vais te le redemander dans quelques jours.`, at: Date.now() });
    if (results.length) ch.messages.push({ role: 'system', text: results.map((r) => (r.ok ? '✔ Réussi — prochaine révision plus tard' : '✗ À revoir demain')).join(' · '), at: Date.now() });
  });
  if (isHere()) await drawMessages(chatRef());

  const st = store.settings();
  if (call && call.chatId === chatId) {
    callState('speaking', clean);
    speech.speak(clean, speech.langById(st.coachLang).speech, st.coachVoice, {
      onEnd: () => { if (call && call.chatId === chatId) startListening(chatId); },
    });
    return;
  }
  if (st.speakReplies && isHere()) {
    speech.speak(clean, speech.langById(st.coachLang).speech, st.coachVoice, {
      onEnd: () => { if (handsFreeActive && isHere()) startListening(chatId); },
    });
  } else if (handsFreeActive && isHere()) startListening(chatId);
}
