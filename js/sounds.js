// Moteur de sons.
// Les sons « générés » sont fabriqués en direct par le navigateur (Web Audio) : aucun fichier,
// aucune licence à payer. Le catalogue est prêt à recevoir des pistes achetées plus tard
// (source: 'remote', avec une URL) ou des fichiers que tu importes toi-même (source: 'file').
import * as store from './store.js';

export const CATEGORIES = [
  { id: 'pluie', name: 'Pluie' },
  { id: 'bruits', name: 'Bruits' },
  { id: 'nature', name: 'Nature' },
  { id: 'ondes', name: 'Ondes' },
  { id: 'musique', name: 'Musique' },
  { id: 'mes', name: 'Mes fichiers' },
];

// Catalogue de base. `gen` = recette de génération. `remote` = pistes à acheter/brancher plus tard.
export const CATALOG = [
  { id: 'rain-soft', cat: 'pluie', emoji: '🌧️', name: 'Pluie douce', desc: 'Pluie fine sur la fenêtre', gen: { type: 'rain', intensity: 0.5 } },
  { id: 'rain-heavy', cat: 'pluie', emoji: '⛈️', name: 'Grosse pluie', desc: 'Averse + grondements lointains', gen: { type: 'rain', intensity: 1, thunder: true } },
  { id: 'rain-roof', cat: 'pluie', emoji: '🏠', name: 'Pluie sur le toit', desc: 'Son plus sourd, cocooning', gen: { type: 'rain', intensity: 0.7, muffled: true } },
  { id: 'noise-white', cat: 'bruits', emoji: '⚪', name: 'Bruit blanc', desc: 'Masque les bruits autour', gen: { type: 'noise', color: 'white' } },
  { id: 'noise-pink', cat: 'bruits', emoji: '🌸', name: 'Bruit rose', desc: 'Plus doux que le blanc', gen: { type: 'noise', color: 'pink' } },
  { id: 'noise-brown', cat: 'bruits', emoji: '🟤', name: 'Bruit brun', desc: 'Grave, très apaisant', gen: { type: 'noise', color: 'brown' } },
  { id: 'ocean', cat: 'nature', emoji: '🌊', name: 'Océan', desc: 'Vagues lentes', gen: { type: 'ocean' } },
  { id: 'stream', cat: 'nature', emoji: '💧', name: 'Ruisseau', desc: 'Eau qui coule', gen: { type: 'stream' } },
  { id: 'fire', cat: 'nature', emoji: '🔥', name: 'Feu de foyer', desc: 'Crépitements', gen: { type: 'fire' } },
  { id: 'wave-beta', cat: 'ondes', emoji: '🎯', name: 'Bêta 18 Hz', desc: 'Concentration active · écouteurs', gen: { type: 'binaural', base: 210, beat: 18 } },
  { id: 'wave-alpha', cat: 'ondes', emoji: '🧘', name: 'Alpha 10 Hz', desc: 'Calme et alerte · écouteurs', gen: { type: 'binaural', base: 200, beat: 10 } },
  { id: 'wave-gamma', cat: 'ondes', emoji: '⚡', name: 'Gamma 40 Hz', desc: 'Effort intense · écouteurs', gen: { type: 'binaural', base: 240, beat: 40 } },
  { id: 'wave-theta', cat: 'ondes', emoji: '🌙', name: 'Thêta 6 Hz', desc: 'Pauses, détente · écouteurs', gen: { type: 'binaural', base: 180, beat: 6 } },
  { id: 'music-lofi', cat: 'musique', emoji: '🎧', name: 'Lo-fi étude', desc: 'Bientôt : catalogue sous licence', remote: true },
  { id: 'music-piano', cat: 'musique', emoji: '🎹', name: 'Piano calme', desc: 'Bientôt : catalogue sous licence', remote: true },
  { id: 'music-ambient', cat: 'musique', emoji: '🌌', name: 'Ambiant IA', desc: 'Bientôt : pistes générées par IA', remote: true },
];

export function allSounds() {
  const custom = store.get().customSounds.map((s) => ({
    id: s.id, cat: 'mes', emoji: '📁', name: s.name, desc: 'Fichier importé', file: s.blobId,
  }));
  return [...CATALOG, ...custom];
}
export function soundById(id) { return allSounds().find((s) => s.id === id); }

// ---------- Génération ----------
let ctx = null, master = null;
let current = null; // { sound, nodes: [], timers: [], audioEl }
let playlist = null; // { pl, index, timer }
const listeners = new Set();
export function onState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach((fn) => fn(state())); }
export function state() {
  return {
    playing: !!current && !current.paused,
    paused: !!current?.paused,
    sound: current?.sound || null,
    playlist: playlist ? { name: playlist.pl.name, index: playlist.index, total: playlist.pl.items.length } : null,
  };
}

function ensureCtx() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = store.settings().volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const noiseCache = {};
function noiseBuffer(color) {
  if (noiseCache[color]) return noiseCache[color];
  const len = ctx.sampleRate * 6;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'white') d[i] = w * 0.35;
      else if (color === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09; b6 = w * 0.115926;
      } else { // brown
        last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2;
      }
    }
    // fondu aux extrémités pour une boucle sans clic
    const f = 2000;
    for (let i = 0; i < f; i++) { const k = i / f; d[i] *= k; d[len - 1 - i] *= k; }
  }
  noiseCache[color] = buf;
  return buf;
}

function noiseSource(color) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(color); s.loop = true;
  // départ aléatoire pour que deux couches ne soient pas identiques
  s.start(0, Math.random() * 5);
  return s;
}

function filter(type, freq, q = 0.7) {
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f;
}
function gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; }
function lfo(rate, depth, target) {
  const o = ctx.createOscillator(); o.frequency.value = rate;
  const g = gain(depth); o.connect(g).connect(target); o.start(); return [o, g];
}

function build(gen, out) {
  const nodes = [], timers = [];
  const add = (...n) => { nodes.push(...n); return n[0]; };

  if (gen.type === 'noise') {
    const s = add(noiseSource(gen.color));
    s.connect(out);
  }

  if (gen.type === 'rain') {
    const bed = add(noiseSource('pink'));
    const hp = add(filter('highpass', gen.muffled ? 200 : 500));
    const lp = add(filter('lowpass', gen.muffled ? 1800 : 7000));
    const g = add(gain(0.55 * gen.intensity + 0.25));
    bed.connect(hp).connect(lp).connect(g).connect(out);
    // gouttes : petites rafales de bruit filtré, à intervalles aléatoires
    const drops = add(gain(gen.muffled ? 0.25 : 0.45));
    drops.connect(out);
    const dropLoop = () => {
      if (!ctx) return;
      const n = Math.round(2 + Math.random() * 6 * gen.intensity);
      for (let i = 0; i < n; i++) {
        const t = ctx.currentTime + Math.random() * 0.25;
        const src = ctx.createBufferSource(); src.buffer = noiseBuffer('white');
        const bp = filter('bandpass', (gen.muffled ? 900 : 2500) + Math.random() * 3000, 4);
        const eg = ctx.createGain(); eg.gain.setValueAtTime(0, t);
        eg.gain.linearRampToValueAtTime(0.4 + Math.random() * 0.5, t + 0.003);
        eg.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.05);
        const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (pan) pan.pan.value = Math.random() * 2 - 1;
        src.connect(bp).connect(eg);
        (pan ? eg.connect(pan) : eg).connect(drops);
        src.start(t, Math.random() * 5, 0.12);
      }
      timers.push(setTimeout(dropLoop, 250));
    };
    dropLoop();
    if (gen.thunder) {
      const rumble = add(noiseSource('brown'));
      const rlp = add(filter('lowpass', 120));
      const rg = add(gain(0));
      rumble.connect(rlp).connect(rg).connect(out);
      const thunder = () => {
        if (!ctx) return;
        const t = ctx.currentTime;
        rg.gain.cancelScheduledValues(t);
        rg.gain.setValueAtTime(0, t);
        rg.gain.linearRampToValueAtTime(0.9 + Math.random() * 0.6, t + 0.6 + Math.random());
        rg.gain.linearRampToValueAtTime(0, t + 5 + Math.random() * 4);
        timers.push(setTimeout(thunder, 18000 + Math.random() * 30000));
      };
      timers.push(setTimeout(thunder, 6000));
    }
  }

  if (gen.type === 'ocean') {
    const s = add(noiseSource('brown'));
    const s2 = add(noiseSource('pink'));
    const lp = add(filter('lowpass', 700));
    const g = add(gain(0.5));
    const g2 = add(gain(0.12));
    s.connect(lp).connect(g).connect(out);
    s2.connect(filter('highpass', 1500)).connect(g2).connect(out);
    add(...lfo(0.09, 0.4, g.gain));
    add(...lfo(0.09, 0.1, g2.gain));
    add(...lfo(0.09, 400, lp.frequency));
  }

  if (gen.type === 'stream') {
    const s = add(noiseSource('white'));
    const bp = add(filter('bandpass', 1400, 0.6));
    const g = add(gain(0.6));
    s.connect(bp).connect(g).connect(out);
    add(...lfo(3.1, 500, bp.frequency));
    add(...lfo(0.7, 0.15, g.gain));
    const s2 = add(noiseSource('brown'));
    s2.connect(filter('lowpass', 400)).connect(gain(0.35)).connect(out);
  }

  if (gen.type === 'fire') {
    const s = add(noiseSource('brown'));
    s.connect(filter('lowpass', 500)).connect(gain(0.7)).connect(out);
    const crackOut = add(gain(0.5)); crackOut.connect(out);
    const crack = () => {
      if (!ctx) return;
      const n = Math.random() < 0.3 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const t = ctx.currentTime + Math.random() * 0.1;
        const src = ctx.createBufferSource(); src.buffer = noiseBuffer('white');
        const hp = filter('highpass', 1500 + Math.random() * 3000);
        const eg = ctx.createGain(); eg.gain.setValueAtTime(0.9 * Math.random(), t);
        eg.gain.exponentialRampToValueAtTime(0.001, t + 0.01 + Math.random() * 0.03);
        src.connect(hp).connect(eg).connect(crackOut);
        src.start(t, Math.random() * 5, 0.06);
      }
      timers.push(setTimeout(crack, 60 + Math.random() * 400));
    };
    crack();
  }

  if (gen.type === 'binaural') {
    // Une fréquence par oreille : le cerveau perçoit la différence (le « battement »).
    const merger = add(ctx.createChannelMerger(2));
    const l = add(ctx.createOscillator()); l.frequency.value = gen.base;
    const r = add(ctx.createOscillator()); r.frequency.value = gen.base + gen.beat;
    const gl = add(gain(0.18)), gr = add(gain(0.18));
    l.connect(gl).connect(merger, 0, 0);
    r.connect(gr).connect(merger, 0, 1);
    l.start(); r.start();
    // léger lit de bruit rose pour adoucir
    const bed = add(noiseSource('pink'));
    bed.connect(filter('lowpass', 900)).connect(gain(0.12)).connect(out);
    merger.connect(out);
  }

  return { nodes, timers };
}

function teardown() {
  if (!current) return;
  const c = current; current = null;
  c.timers?.forEach(clearTimeout);
  if (c.out) {
    const t = ctx.currentTime;
    c.out.gain.setTargetAtTime(0, t, 0.15);
    setTimeout(() => {
      c.nodes.forEach((n) => { try { n.stop?.(); } catch { /* */ } try { n.disconnect(); } catch { /* */ } });
      try { c.out.disconnect(); } catch { /* */ }
    }, 700);
  }
  if (c.audioEl) { c.audioEl.pause(); c.audioEl.src = ''; }
}

export async function play(id, { keepPlaylist = false } = {}) {
  const sound = soundById(id);
  if (!sound || sound.remote) return false;
  if (!keepPlaylist) stopPlaylist(false);
  teardown();
  ensureCtx();
  if (sound.file) {
    const url = await store.blobURL(sound.file);
    const el = new Audio(url); el.loop = true; el.volume = store.settings().volume;
    await el.play().catch(() => {});
    current = { sound, nodes: [], timers: [], audioEl: el };
  } else {
    const out = ctx.createGain(); out.gain.value = 0;
    out.connect(master);
    const { nodes, timers } = build(sound.gen, out);
    out.gain.setTargetAtTime(1, ctx.currentTime, 0.4); // fondu d'entrée
    current = { sound, nodes, timers, out };
  }
  setMediaSession(sound);
  emit();
  return true;
}

export function stop() { stopPlaylist(false); teardown(); emit(); }

export function pause() {
  if (!current || current.paused) return;
  current.paused = true;
  if (current.audioEl) current.audioEl.pause(); else ctx.suspend();
  emit();
}
export function resume() {
  if (!current || !current.paused) return;
  current.paused = false;
  if (current.audioEl) current.audioEl.play(); else ctx.resume();
  emit();
}
export function toggle() { if (!current) return; current.paused ? resume() : pause(); }

export function setVolume(v) {
  store.update((d) => { d.settings.volume = v; });
  if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  if (current?.audioEl) current.audioEl.volume = v;
}

// ---------- Listes de lecture ----------
export function playPlaylist(pl, index = 0) {
  stopPlaylist(false);
  if (!pl.items.length) return;
  playlist = { pl, index, timer: null };
  const step = () => {
    if (!playlist) return;
    const item = playlist.pl.items[playlist.index % playlist.pl.items.length];
    play(item.soundId, { keepPlaylist: true });
    playlist.timer = setTimeout(() => { playlist.index = (playlist.index + 1) % playlist.pl.items.length; step(); }, Math.max(1, item.minutes) * 60000);
  };
  step();
}
function stopPlaylist(doEmit = true) {
  if (playlist?.timer) clearTimeout(playlist.timer);
  playlist = null;
  if (doEmit) emit();
}

// Démarre ce qu'une séance a choisi : { type: 'sound'|'playlist'|'none', id }
export function startChoice(choice) {
  if (!choice || choice.type === 'none') return;
  if (choice.type === 'sound') play(choice.id);
  if (choice.type === 'playlist') {
    const pl = store.get().playlists.find((p) => p.id === choice.id);
    if (pl) playPlaylist(pl);
  }
}

function setMediaSession(sound) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: sound.name, artist: 'Bulle', album: 'Sons d’étude' });
    navigator.mediaSession.setActionHandler('pause', pause);
    navigator.mediaSession.setActionHandler('play', resume);
  } catch { /* ignore */ }
}
