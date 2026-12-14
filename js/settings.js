// Réglages : clé du coach, langue et voix, rythme par défaut, consignes après pause, sauvegarde.
import * as store from './store.js';
import * as speech from './speech.js';
import * as focus from './focus.js';
import { esc, $, $$, setTitle, toast, confirmBox } from './ui.js';

const MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5 — le plus intelligent (recommandé)' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5 — environ 2× moins cher' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5 — très économique, moins fort' },
];

export function render(el) {
  setTitle('Réglages');
  const s = store.settings();
  const lang = speech.langById(s.coachLang);
  const voices = speech.voicesFor(lang.speech);
  el.innerHTML = `
    <h2>Coach</h2>
    <div class="card">
      <label for="st-key">Clé API Claude</label>
      <input id="st-key" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(s.apiKey)}">
      <p class="muted small">Crée-la sur <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a> (compte séparé de claude.ai, payé à l’usage). Elle reste seulement sur ce téléphone. Mets une limite de dépense mensuelle dans la console pour dormir tranquille.</p>
      <label for="st-model">Modèle</label>
      <select id="st-model">${MODELS.map((m) => `<option value="${m.id}" ${m.id === s.model ? 'selected' : ''}>${m.name}</option>`).join('')}</select>
      <label for="st-lang">Langue et ton du coach</label>
      <select id="st-lang">${speech.LANGS.map((l) => `<option value="${l.id}" ${l.id === s.coachLang ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
    </div>

    <h2>Voix du coach</h2>
    <div class="card">
      <div class="seg" id="st-engine">
        <button data-v="device" class="${s.voiceEngine !== 'elevenlabs' ? 'active' : ''}">Téléphone (gratuit)</button>
        <button data-v="elevenlabs" class="${s.voiceEngine === 'elevenlabs' ? 'active' : ''}">ElevenLabs (naturelle)</button>
      </div>
      ${s.voiceEngine === 'elevenlabs' ? `
        <label for="st-xi">Clé API ElevenLabs</label>
        <input id="st-xi" type="password" autocomplete="off" placeholder="sk_…" value="${esc(s.elevenKey)}">
        <p class="muted small">Sur <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noopener">elevenlabs.io</a> → API Keys. Voix par défaut : Mathieu (chaude, québécoise). Si elle ne joue pas, ajoute-la à « My Voices » dans la Voice Library, ou choisis une des tiennes.</p>
        <div class="row" style="margin-top:8px"><select id="st-xi-voice" class="grow">${s.elevenVoiceId ? `<option value="${esc(s.elevenVoiceId)}">${esc(s.elevenVoiceName)}</option>` : '<option value="">Choisis une voix…</option>'}</select><button class="btn sm" id="st-xi-load">Mes voix</button></div>
        <label for="st-xi-model">Qualité</label>
        <select id="st-xi-model">
          <option value="eleven_flash_v2_5" ${s.elevenModel === 'eleven_flash_v2_5' ? 'selected' : ''}>Rapide (Flash) — moins cher</option>
          <option value="eleven_multilingual_v2" ${s.elevenModel === 'eleven_multilingual_v2' ? 'selected' : ''}>La plus expressive (Multilingual) — 2× plus cher</option>
        </select>` : `
        <label for="st-voice">Voix du téléphone</label>
        <select id="st-voice">${voices.length ? voices.map((v) => `<option ${v.name === s.coachVoice ? 'selected' : ''}>${esc(v.name)}</option>`).join('') : '<option value="">Voix par défaut du téléphone</option>'}</select>
        <p class="muted small">Les meilleures voix sont en haut. Sur iPhone, télécharge une voix « Premium » ou « Améliorée » : Réglages → Accessibilité → Contenu énoncé → Voix → Français (Canada).</p>`}
      <button class="btn sm ghost" id="st-test-voice" style="margin-top:10px">▶ Écouter un exemple</button>
      ${speech.canListen ? '' : '<p class="muted small">Ton navigateur ne permet pas de parler au coach (micro). Sur iPhone, utilise Safari ; sur Android, Chrome.</p>'}
    </div>

    <h2>Séances</h2>
    <div class="card">
      <div class="grid3">
        <div><label for="st-work">Étude (min)</label><input id="st-work" type="number" value="${s.workMin}"></div>
        <div><label for="st-break">Pause (min)</label><input id="st-break" type="number" value="${s.breakMin}"></div>
        <div><label for="st-long">Grande pause</label><input id="st-long" type="number" value="${s.longBreakMin}"></div>
      </div>
      <p class="muted small">La grande pause arrive après chaque 4e bloc.</p>
      <label for="st-prompts">Consignes au retour de pause (une par ligne)</label>
      <textarea id="st-prompts" style="min-height:150px">${esc(s.afterBreakPrompts.join('\n'))}</textarea>
      <label for="st-ideas">Idées pendant la pause (une par ligne)</label>
      <textarea id="st-ideas">${esc(s.breakIdeas.join('\n'))}</textarea>
    </div>

    <h2>Mode focus sur ce téléphone</h2>
    <div class="card small">
      <p>${focus.isStandalone() ? '✔' : '✗'} Appli installée sur l’écran d’accueil ${focus.isStandalone() ? '' : '— <b>fais-le</b> : Partager → « Sur l’écran d’accueil » (iPhone) ou menu ⋮ → « Installer l’application » (Android).'}</p>
      <p>${focus.hasWakeLock() ? '✔' : '✗'} Écran qui reste allumé pendant la séance</p>
      <p>${'Notification' in window ? (Notification.permission === 'granted' ? '✔' : '○') : '✗'} Notifications de fin de pause ${'Notification' in window && Notification.permission !== 'granted' ? '<button class="btn sm ghost" id="st-notif">Autoriser</button>' : ''}</p>
      <p class="muted">Bloquer les autres applis et les notifications du téléphone, ce sera dans l’appli native. D’ici là : active « Ne pas déranger » (ou un mode Concentration sur iPhone) avant chaque séance. Bulle compte quand même chaque fois que tu sors de ta bulle.</p>
    </div>

    <h2>Tes données</h2>
    <div class="card">
      <p class="muted small">Tout est gardé sur ce téléphone seulement. Fais une copie de temps en temps.</p>
      <div class="row wrap">
        <button class="btn sm" id="st-export">Exporter (copie de sauvegarde)</button>
        <label class="btn sm ghost" style="margin:0;color:var(--text)">Importer<input type="file" id="st-import" accept="application/json" hidden></label>
        <button class="btn sm danger" id="st-reset">Tout effacer</button>
      </div>
      <p class="muted small" style="margin-top:8px">La sauvegarde contient tes séances, examens, conversations et le texte de tes documents (pas les photos ni les sons importés).</p>
    </div>
    <p class="muted small center">Bulle · version web 0.4</p>
  `;

  const saveField = (id, fn) => $(id).addEventListener('change', (e) => { store.update((d) => fn(d.settings, e.target.value)); toast('Enregistré'); });
  saveField('#st-key', (st, v) => { st.apiKey = v.trim(); });
  saveField('#st-model', (st, v) => { st.model = v; });
  saveField('#st-lang', (st, v) => { st.coachLang = v; st.coachVoice = ''; });
  $('#st-lang').addEventListener('change', () => render(el));
  $('#st-voice') && saveField('#st-voice', (st, v) => { st.coachVoice = v; });
  $$('#st-engine button').forEach((b) => b.onclick = () => { store.update((d) => { d.settings.voiceEngine = b.dataset.v; }); render(el); });
  if ($('#st-xi')) {
    saveField('#st-xi', (st, v) => { st.elevenKey = v.trim(); });
    saveField('#st-xi-model', (st, v) => { st.elevenModel = v; });
    $('#st-xi-voice').onchange = (e) => {
      const opt = e.target.selectedOptions[0];
      store.update((d) => { d.settings.elevenVoiceId = opt.value; d.settings.elevenVoiceName = opt.textContent.split(' — ')[0]; });
      toast('Voix choisie');
    };
    $('#st-xi-load').onclick = async () => {
      const key = store.settings().elevenKey;
      if (!key) { toast('Colle ta clé ElevenLabs d’abord'); return; }
      try {
        const vs = await speech.elevenVoices(key);
        const cur = store.settings().elevenVoiceId;
        $('#st-xi-voice').innerHTML = '<option value="">Choisis une voix…</option>' + vs.map((v) => `<option value="${esc(v.id)}" ${v.id === cur ? 'selected' : ''}>${esc(v.name)}${v.desc ? ' — ' + esc(v.desc) : ''}</option>`).join('');
        toast(`${vs.length} voix trouvées`);
      } catch (err) { toast(String(err.message || err)); }
    };
  }
  saveField('#st-work', (st, v) => { st.workMin = Math.max(1, +v || 25); });
  saveField('#st-break', (st, v) => { st.breakMin = Math.max(1, +v || 5); });
  saveField('#st-long', (st, v) => { st.longBreakMin = Math.max(1, +v || 15); });
  saveField('#st-prompts', (st, v) => { const xs = v.split('\n').map((x) => x.trim()).filter(Boolean); if (xs.length) st.afterBreakPrompts = xs; });
  saveField('#st-ideas', (st, v) => { const xs = v.split('\n').map((x) => x.trim()).filter(Boolean); if (xs.length) st.breakIdeas = xs; });
  $('#st-test-voice').onclick = () => {
    const st = store.settings();
    const l = speech.langById(st.coachLang);
    const sample = l.id === 'fr-QC-familier' ? 'Salut ! C’est pas pire, ta démarche. Mais regarde ta deuxième ligne : qu’est-ce qui arrive au signe ?' : l.id.startsWith('fr') ? 'Bonjour ! Regarde ta deuxième ligne : que se passe-t-il avec le signe ?' : 'Hi! Look at your second line: what happens to the sign?';
    speech.unlockAudio();
    speech.speak(sample, l.speech, st.coachVoice).then(() => {
      if (st.voiceEngine === 'elevenlabs' && speech.lastElevenError) toast('ElevenLabs : ' + speech.lastElevenError + ' — voix du téléphone utilisée');
    });
  };
  $('#st-notif')?.addEventListener('click', async () => { await focus.askNotifications(); render(el); });
  $('#st-export').onclick = () => {
    const blob = new Blob([store.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bulle-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  $('#st-import').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!(await confirmBox('Remplacer tes données actuelles par cette sauvegarde ?', { ok: 'Remplacer', danger: true }))) return;
    try { store.importJSON(await f.text()); toast('Sauvegarde importée'); render(el); } catch (err) { toast('Fichier invalide'); }
  };
  $('#st-reset').onclick = async () => {
    if (await confirmBox('Tout effacer ? Séances, examens, conversations… C’est définitif.', { ok: 'Tout effacer', danger: true })) {
      store.resetAll(); toast('Données effacées'); render(el);
    }
  };
}
