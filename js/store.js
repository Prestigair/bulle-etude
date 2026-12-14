// Données de l'appli.
// - Les données « légères » (examens, séances, réglages, conversations) sont dans localStorage.
// - Les fichiers lourds (photos de cahier, fichiers audio) sont dans IndexedDB.
// Tout reste sur l'appareil : rien n'est envoyé ailleurs, sauf les messages au coach.
// Pour la future appli native, ce module est le seul à remplacer (SQLite, synchro, etc.).

const KEY = 'bulle.data.v1';

const DEFAULT_DATA = {
  version: 1,
  exams: [],        // { id, name, course, date, weight, targetGrade, grade, notes, createdAt }
  sessions: [],     // voir session.js
  materials: [],    // { id, examId, name, kind: 'theorie'|'exercices', pages: [{ blobId, text, status }], createdAt }
  chats: [],        // { id, title, examId, materialIds, messages: [{ role, text, imageIds, at }], createdAt }
  reviews: [],      // { id, examId, prompt, createdAt, nextAt, step, history: [{at, ok}] }
  playlists: [],    // { id, name, items: [{ soundId, minutes }] }
  customSounds: [], // { id, name, blobId, category }
  settings: {
    apiKey: '',
    model: 'claude-opus-5-5',
    coachLang: 'fr-QC-familier',
    coachVoice: '',
    voiceEngine: 'device', // 'device' (gratuit) ou 'elevenlabs'
    elevenKey: '',
    elevenVoiceId: 'AfA4MIwr090Bo8nXuLcY', // Marcelin : québécois, énergie d'animateur
    elevenVoiceName: 'Marcelin',
    voiceEnergy: 'energique', // 'calme' | 'normal' | 'energique'
    elevenModel: 'eleven_flash_v2_5',
    speakReplies: false,
    handsFree: false,
    workMin: 25,
    breakMin: 5,
    longBreakMin: 15,
    cycles: 4,
    afterBreakPrompts: [
      'Écris de mémoire 3 choses que tu viens d’apprendre, sans regarder tes notes.',
      'Résume en 2 phrases la notion sur laquelle tu travaillais, comme si tu l’expliquais à un ami.',
      'Écris la question qui te bloque le plus en ce moment. On repart avec ça.',
      'Note la prochaine étape précise que tu vas faire en revenant (ex. : « numéro 4b »).',
    ],
    breakIdeas: [
      'Lève-toi, étire-toi, bois un verre d’eau.',
      'Regarde au loin par la fenêtre 20 secondes (tes yeux vont te remercier).',
      'Marche 2 minutes. Pas de téléphone, pas de réseaux.',
      'Respire : 4 secondes inspiration, 4 secondes retenue, 6 secondes expiration, 5 fois.',
    ],
    volume: 0.6,
  },
  activeSession: null,
};

let data = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_DATA);
    const parsed = JSON.parse(raw);
    const out = { ...structuredClone(DEFAULT_DATA), ...parsed, settings: { ...DEFAULT_DATA.settings, ...(parsed.settings || {}) } };
    // il a trouvé Mathieu trop calme : on passe à Marcelin (énergique) une seule fois
    if (!(parsed.settings || {}).voiceEnergy && out.settings.elevenVoiceId === 'ea8mX8XjQt6IYaKiIshC') { out.settings.elevenVoiceId = 'AfA4MIwr090Bo8nXuLcY'; out.settings.elevenVoiceName = 'Marcelin'; }
    if (!out.settings.elevenVoiceId) { out.settings.elevenVoiceId = DEFAULT_DATA.settings.elevenVoiceId; out.settings.elevenVoiceName = DEFAULT_DATA.settings.elevenVoiceName; }
    return out;
  } catch {
    return structuredClone(DEFAULT_DATA);
  }
}

export function save() {
  localStorage.setItem(KEY, JSON.stringify(data));
  listeners.forEach((fn) => fn(data));
}

export function get() { return data; }
export function settings() { return data.settings; }
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function update(fn) { fn(data); save(); }

export function exportJSON() { return JSON.stringify(data, null, 2); }
export function importJSON(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.sessions)) throw new Error('Fichier invalide');
  data = { ...structuredClone(DEFAULT_DATA), ...parsed, settings: { ...DEFAULT_DATA.settings, ...(parsed.settings || {}) } };
  save();
}
export function resetAll() { data = structuredClone(DEFAULT_DATA); save(); }

export function examById(id) { return data.exams.find((e) => e.id === id); }

// ---------- IndexedDB pour les fichiers ----------
let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('bulle-files', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('blobs');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export async function putBlob(blob, id = uid()) {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').put(blob, id);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
  return id;
}

export async function getBlob(id) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction('blobs').objectStore('blobs').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteBlob(id) {
  const d = await db();
  return new Promise((resolve) => {
    const tx = d.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').delete(id);
    tx.oncomplete = resolve; tx.onerror = resolve;
  });
}

const urlCache = new Map();
export async function blobURL(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await getBlob(id);
  if (!b) return '';
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}

// Demande au navigateur de ne pas effacer nos données si l'espace manque.
export async function askPersistence() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* ignore */ }
}
