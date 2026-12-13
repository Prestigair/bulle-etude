// Voix : parler au coach (reconnaissance vocale) et l'entendre répondre (synthèse vocale).
// Utilise ce qui est intégré au téléphone : gratuit, rien à installer.
// Pour la version payante plus tard : on pourra brancher une voix IA plus naturelle
// (ex. ElevenLabs) en remplaçant seulement speak().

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

export function voicesFor(langCode) {
  if (!canSpeak) return [];
  const all = speechSynthesis.getVoices();
  const exact = all.filter((v) => v.lang.replace('_', '-').toLowerCase() === langCode.toLowerCase());
  const base = all.filter((v) => v.lang.toLowerCase().startsWith(langCode.slice(0, 2).toLowerCase()));
  return exact.length ? [...exact, ...base.filter((v) => !exact.includes(v))] : base;
}

// Nettoie le markdown/LaTeX pour que la lecture à voix haute soit naturelle.
function speakable(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' (voir le calcul à l’écran) ')
    .replace(/\$\$?([^$]+)\$\$?/g, '$1')
    .replace(/[*_#>`]/g, '')
    .replace(/\\(frac|sqrt|cdot|times)/g, (m, w) => ({ frac: ' sur ', sqrt: ' racine de ', cdot: ' fois ', times: ' fois ' }[w]))
    .replace(/\n{2,}/g, '. ')
    .trim();
}

export function speak(text, langCode, voiceName = '', { onEnd } = {}) {
  if (!canSpeak) { onEnd?.(); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(speakable(text));
  u.lang = langCode;
  const vs = voicesFor(langCode);
  u.voice = vs.find((v) => v.name === voiceName) || vs[0] || null;
  u.rate = 1.03;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  speechSynthesis.speak(u);
}
export function stopSpeaking() { if (canSpeak) speechSynthesis.cancel(); }

// Les voix se chargent de façon asynchrone sur certains navigateurs.
if (canSpeak) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
