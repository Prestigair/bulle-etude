// Voix : parler au coach (reconnaissance vocale) et l'entendre répondre (synthèse vocale).
// Utilise ce qui est intégré au téléphone : gratuit, rien à installer.
// Voix plus chaude en option : ElevenLabs (payant à l'usage, clé dans Réglages).
import * as store from './store.js';

export const LANGS = [
  { id: 'fr-QC-familier', name: 'Français québécois (familier)', speech: 'fr-CA',
    style: 'Parle en français québécois familier, comme un tuteur cool du cégep : tutoie, utilise des tournures québécoises naturelles (« pas pire », « c’est correct », « on y va », « ben oui », « t’sais »), sans caricaturer ni mettre du joual dans chaque phrase. Les termes scolaires restent exacts.' },
  { id: 'fr-QC', name: 'Français québécois (neutre)', speech: 'fr-CA',
    style: 'Parle en français du Québec, clair et chaleureux, en tutoyant. Utilise le vocabulaire scolaire québécois (cégep, examen intra, travail pratique).' },
  { id: 'fr-FR', name: 'Français (standard)', speech: 'fr-FR',
    style: 'Parle en français standard, clair, en tutoyant.' },
  { id: 'en-casual', name: 'English (casual)', speech: 'en-CA',
    style: 'Speak casual, friendly English, like a laid-back older student tutoring a friend.' },
  { id: 'en', name: 'English (standard)', speech: 'en-US',
    style: 'Speak clear, friendly standard English.' },
  { id: 'es', name: 'Español', speech: 'es-MX',
    style: 'Habla en español latinoamericano, cercano y claro, tuteando.' },
  { id: 'pt', name: 'Português', speech: 'pt-BR',
    style: 'Fale em português do Brasil, de forma próxima e clara.' },
  { id: 'ht', name: 'Kreyòl ayisyen', speech: 'fr-CA',
    style: 'Pale an kreyòl ayisyen, yon fason senp e zanmitay. Kenbe tèm lekòl yo kòrèk (ou ka bay tèm franse a ant parantèz).' },
  { id: 'ar', name: 'العربية', speech: 'ar-SA',
    style: 'تحدث بالعربية الفصحى المبسطة بأسلوب ودود وواضح.' },
];

export function langById(id) { return LANGS.find((l) => l.id === id) || LANGS[0]; }

// ---------- Reconnaissance vocale ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!SR;
let rec = null;

// onResult(texte final), onInterim(texte partiel), onEnd()
export function listen(langCode, { onResult, onInterim, onEnd, onError } = {}) {
  if (!SR) { onError?.('unsupported'); return null; }
  stopListening();
  rec = new SR();
  rec.lang = langCode;
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    onInterim?.(finalText + interim);
  };
  rec.onerror = (e) => onError?.(e.error);
  rec.onend = () => { rec = null; if (finalText.trim()) onResult?.(finalText.trim()); onEnd?.(); };
  try { rec.start(); } catch (err) { onError?.(String(err)); }
  return rec;
}
export function stopListening() { try { rec?.stop(); } catch { /* */ } }
export function isListening() { return !!rec; }

// ---------- Synthèse vocale ----------
export const canSpeak = 'speechSynthesis' in window;

// Classe les voix du téléphone : les voix « Premium », « Enhanced », « Natural »,
// « Neural » ou Google sont beaucoup plus chaudes que les voix de base.
function voiceScore(v) {
  const n = v.name.toLowerCase();
  let s = 0;
  if (/premium|natural|neural|naturelle/.test(n)) s += 30;
  if (/enhanced|améliorée|amelioree/.test(n)) s += 20;
  if (/google/.test(n)) s += 12;
  if (/siri/.test(n)) s += 10;
  if (/compact|eloquence|espeak|robot/.test(n)) s -= 30;
  if (!v.localService) s += 3;
  return s;
}

export function voicesFor(langCode) {
  if (!canSpeak) return [];
  const all = speechSynthesis.getVoices();
  const lc = langCode.toLowerCase();
  const exact = all.filter((v) => v.lang.replace('_', '-').toLowerCase() === lc);
  const base = all.filter((v) => v.lang.toLowerCase().startsWith(lc.slice(0, 2)) && !exact.includes(v));
  const byScore = (a, b) => voiceScore(b) - voiceScore(a);
  return [...exact.sort(byScore), ...base.sort(byScore)];
}

// Nettoie le markdown/LaTeX pour que la lecture à voix haute soit naturelle.
export function speakable(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' (voir le calcul à l’écran) ')
    .replace(/\$\$?([^$]+)\$\$?/g, '$1')
    .replace(/[*_#>`]/g, '')
    .replace(/\\(frac|sqrt|cdot|times)/g, (m, w) => ({ frac: ' sur ', sqrt: ' racine de ', cdot: ' fois ', times: ' fois ' }[w]))
    .replace(/\^2\b/g, ' au carré').replace(/\^3\b/g, ' au cube').replace(/\^(\d+)/g, ' exposant $1')
    .replace(/√/g, 'racine de ')
    .replace(/\n{2,}/g, '. ')
    .trim();
}

// Un seul lecteur audio, « débloqué » au premier toucher (exigé par iPhone).
let player = null;
function getPlayer() {
  if (!player) { player = new Audio(); player.preload = 'auto'; }
  return player;
}
function silentWavURL() {
  const sr = 8000, n = 400, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
export function unlockAudio() {
  const p = getPlayer();
  if (p.dataset?.unlocked) return;
  p.src = silentWavURL();
  p.play().then(() => { p.pause(); p.dataset.unlocked = '1'; }).catch(() => {});
}

let speakToken = 0;

// Voix ElevenLabs (payante, très naturelle). Retourne false si ça échoue.
async function speakEleven(text, st, onEnd, token) {
  if (!st.elevenKey || !st.elevenVoiceId) return false;
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(st.elevenVoiceId)}?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': st.elevenKey, Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text: speakable(text),
        model_id: st.elevenModel || 'eleven_flash_v2_5',
        // stabilité élevée + style bas = voix posée et rassurante
        voice_settings: { stability: 0.6, similarity_boost: 0.75, style: 0.1, use_speaker_boost: true, speed: 0.95 },
      }),
    });
    if (!res.ok) {
      let detail = '';
      try { const j = await res.json(); detail = j?.detail?.status || j?.detail?.message || ''; } catch { /* */ }
      if (res.status === 401) throw new Error('clé refusée');
      if (res.status === 404 || /voice/i.test(detail)) throw new Error('voix introuvable : ajoute-la à « My Voices » sur ElevenLabs');
      if (/quota|credit/i.test(detail)) throw new Error('crédits épuisés ce mois-ci');
      throw new Error('HTTP ' + res.status + (detail ? ' ' + detail : ''));
    }
    const blob = await res.blob();
    if (token !== speakToken) return true; // annulé entre-temps
    const p = getPlayer();
    if (p.src?.startsWith('blob:')) URL.revokeObjectURL(p.src);
    p.src = URL.createObjectURL(blob);
    p.onended = () => onEnd?.();
    p.onerror = () => onEnd?.();
    await p.play();
    return true;
  } catch (err) {
    lastElevenError = String(err?.message || err);
    return false;
  }
}
export let lastElevenError = '';

function speakDevice(text, langCode, voiceName, onEnd) {
  if (!canSpeak) { onEnd?.(); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(speakable(text));
  u.lang = langCode;
  const vs = voicesFor(langCode);
  u.voice = vs.find((v) => v.name === voiceName) || vs[0] || null;
  u.rate = 0.96;   // un peu plus lent = plus calme
  u.pitch = 0.95;  // un peu plus grave = plus chaud
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  speechSynthesis.speak(u);
}

export async function speak(text, langCode, voiceName = '', { onEnd } = {}) {
  stopSpeaking();
  const token = ++speakToken;
  const st = store.settings();
  if (st.voiceEngine === 'elevenlabs') {
    const ok = await speakEleven(text, st, onEnd, token);
    if (ok || token !== speakToken) return;
  }
  speakDevice(text, langCode, voiceName, onEnd);
}

export function stopSpeaking() {
  speakToken++;
  if (canSpeak) speechSynthesis.cancel();
  if (player && !player.paused) player.pause();
}

// Liste les voix du compte ElevenLabs (celles ajoutées dans « My Voices »).
export async function elevenVoices(key) {
  const res = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
  if (!res.ok) throw new Error(res.status === 401 ? 'Clé ElevenLabs refusée' : 'HTTP ' + res.status);
  const data = await res.json();
  return (data.voices || []).map((v) => ({
    id: v.voice_id, name: v.name,
    desc: [v.labels?.gender, v.labels?.accent, v.labels?.description || v.labels?.descriptive].filter(Boolean).join(' · '),
  }));
}

// Les voix se chargent de façon asynchrone sur certains navigateurs.
if (canSpeak) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
