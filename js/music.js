// Musique de concentration générée en direct, qui ne se répète jamais.
// Aucun fichier, aucun droit d'auteur : les accords, les notes et les rythmes sont
// tirés au hasard à partir de règles musicales simples, et la tonalité change
// toutes les quelques minutes. Chaque séance est une pièce unique.
//
// Styles : 'ambient' (nappes lentes), 'piano' (notes de piano douces),
//          'lofi' (accords + petit beat feutré), 'night' (ambiant sombre et grave).

const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
// degrés d'accords (0 = I) et transitions qui sonnent bien
const MOVES = { 0: [3, 4, 5, 1], 1: [4, 3], 2: [5, 3], 3: [0, 4, 1, 5], 4: [0, 5, 3], 5: [3, 1, 4, 0] };

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

function impulse(ctx, seconds = 4, decay = 2.5) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function createMusic(ctx, out, style = 'ambient', opts = {}) {
  opts = { mod: 0, modDepth: 0.12, ...opts };
  const timers = new Set();
  const nodes = [];
  let stopped = false;
  // Planifie la suite. Si le son est en pause (contexte suspendu), on attend au lieu
  // d'empiler des notes à un instant figé.
  const at = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (stopped) return;
      if (ctx.state !== 'running') { at(fn, 500); return; }
      fn();
    }, ms);
    timers.add(t);
  };

  // ---- modulation douce optionnelle (style « focus » : amplitude qui ondule vite et
  // très légèrement, l'idée popularisée par les musiques de concentration) ----
  let dest = out;
  if (opts.mod) {
    const am = ctx.createGain(); am.gain.value = 1 - opts.modDepth;
    const lfoO = ctx.createOscillator(); lfoO.frequency.value = opts.mod;
    const lfoG = ctx.createGain(); lfoG.gain.value = opts.modDepth;
    lfoO.connect(lfoG).connect(am.gain); lfoO.start();
    am.connect(out); dest = am; nodes.push(am, lfoO, lfoG);
  }
  out = dest;

  // ---- bus : sec + réverbe ----
  const bus = ctx.createGain(); bus.gain.value = style === 'lofi' ? 0.55 : 0.5;
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = style === 'lofi' ? 2600 : style === 'night' ? 1800 : 4200;
  const verb = ctx.createConvolver(); verb.buffer = impulse(ctx, style === 'lofi' ? 2.2 : 5, style === 'lofi' ? 3 : 2.2);
  const wet = ctx.createGain(); wet.gain.value = style === 'lofi' ? 0.25 : 0.55;
  bus.connect(tone); tone.connect(out); tone.connect(verb); verb.connect(wet); wet.connect(out);
  nodes.push(bus, tone, verb, wet);

  // ---- harmonie ----
  let mode = style === 'night' ? MINOR : Math.random() < 0.6 ? MAJOR : MINOR;
  let root = (style === 'night' ? 45 : 48) + Math.floor(rand(0, 7)); // La2..Ré3 / Do3..Fa#3
  let degree = 0;
  const scaleNote = (deg, octave = 0) => root + mode[((deg % 7) + 7) % 7] + 12 * (Math.floor(deg / 7) + octave);
  const chord = (deg) => [scaleNote(deg), scaleNote(deg + 2), scaleNote(deg + 4), Math.random() < 0.5 ? scaleNote(deg + 6) : scaleNote(deg + 7)];

  // ---- instruments ----
  function pad(midi, when, dur, vol = 0.05) {
    const g = ctx.createGain(); g.gain.value = 0;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4;
    f.frequency.setValueAtTime(rand(500, 900), when);
    f.frequency.linearRampToValueAtTime(rand(900, 1800), when + dur / 2);
    f.frequency.linearRampToValueAtTime(rand(500, 900), when + dur);
    const att = Math.min(3.5, dur * 0.35), rel = Math.min(4.5, dur * 0.45);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + att);
    g.gain.setValueAtTime(vol, when + dur - rel);
    g.gain.linearRampToValueAtTime(0, when + dur);
    f.connect(g).connect(bus);
    for (const det of [-7, 6]) {
      const o = ctx.createOscillator(); o.type = style === 'night' ? 'sine' : 'triangle';
      o.frequency.value = NOTE(midi); o.detune.value = det + rand(-2, 2);
      o.connect(f); o.start(when); o.stop(when + dur + 0.1);
    }
  }

  function key(midi, when, vol = 0.12, length = 3.5, soft = false) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + (soft ? 0.03 : 0.008));
    g.gain.exponentialRampToValueAtTime(vol * 0.35, when + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0008, when + length);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(soft ? 1400 : 3200, when);
    f.frequency.exponentialRampToValueAtTime(soft ? 500 : 900, when + length);
    f.connect(g).connect(bus);
    const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = NOTE(midi);
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = NOTE(midi) * 2.001;
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o1.connect(f); o2.connect(g2).connect(f);
    o1.start(when); o2.start(when); o1.stop(when + length + 0.1); o2.stop(when + length + 0.1);
  }

  // percussions feutrées (lo-fi)
  let noiseBuf = null;
  const noise = () => {
    if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; return s;
  };
  const drumBus = ctx.createGain(); drumBus.gain.value = 0.5; drumBus.connect(out); nodes.push(drumBus);
  function kick(when) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(110, when); o.frequency.exponentialRampToValueAtTime(42, when + 0.18);
    g.gain.setValueAtTime(0.55, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.35);
    o.connect(g).connect(drumBus); o.start(when); o.stop(when + 0.4);
  }
  function snare(when) {
    const s = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 0.7;
    g.gain.setValueAtTime(0.22, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.2);
    s.connect(f).connect(g).connect(drumBus); s.start(when, Math.random() * 0.5, 0.25);
  }
  function hat(when, v = 0.05) {
    const s = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'highpass'; f.frequency.value = 7000;
    g.gain.setValueAtTime(v, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
    s.connect(f).connect(g).connect(drumBus); s.start(when, Math.random() * 0.5, 0.06);
  }
  function crackle() {
    // craquements de vinyle, aléatoires
    const t = ctx.currentTime + Math.random() * 0.2;
    const s = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'highpass'; f.frequency.value = 2500 + Math.random() * 3000;
    g.gain.setValueAtTime(Math.random() * 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
    s.connect(f).connect(g).connect(drumBus); s.start(t, Math.random() * 0.9, 0.02);
    at(crackle, 40 + Math.random() * 300);
  }

  // ---- déroulement ----
  let chordsSinceKeyChange = 0;
  function nextChord() {
    degree = pick(MOVES[degree] || [0]);
    chordsSinceKeyChange++;
    // change de tonalité de temps en temps (≈ toutes les 3-5 minutes) pour rester frais
    if (chordsSinceKeyChange > rand(14, 24)) {
      chordsSinceKeyChange = 0;
      root += pick([-5, -2, 2, 5, 7, -7]);
      if (root < 43) root += 12; if (root > 55) root -= 12;
      if (style !== 'night' && Math.random() < 0.3) mode = mode === MAJOR ? MINOR : MAJOR;
      degree = 0;
    }
    return chord(degree);
  }

  if (style === 'ambient' || style === 'night') {
    const loop = () => {
      const now = ctx.currentTime + 0.1;
      const dur = rand(9, 15);
      const notes = nextChord();
      notes.forEach((n, i) => pad(n + (i === 0 ? -12 : 0), now + i * rand(0, 0.8), dur + 3, style === 'night' ? 0.06 : 0.045));
      // quelques notes claires qui flottent par-dessus
      const sparkles = style === 'night' ? Math.floor(rand(0, 2)) : Math.floor(rand(1, 4));
      for (let i = 0; i < sparkles; i++) key(scaleNote(degree + pick([0, 2, 4, 7, 9]), 2), now + rand(1, dur - 1), 0.035, 5, true);
      at(loop, dur * 1000);
    };
    loop();
  }

  if (style === 'piano') {
    const loop = () => {
      const now = ctx.currentTime + 0.1;
      const dur = rand(7, 11);
      const notes = nextChord();
      key(notes[0] - 12, now, 0.09, 6, true);
      // arpège libre, jamais deux fois le même
      let t = rand(0.4, 1);
      while (t < dur - 0.5) {
        const n = Math.random() < 0.7 ? pick(notes) + 12 : scaleNote(degree + pick([0, 2, 4, 5, 7]), 2);
        key(n, now + t, rand(0.04, 0.08), 4, true);
        t += pick([0.5, 0.75, 1, 1, 1.5, 2]);
      }
      pad(notes[1], now, dur, 0.012);
      at(loop, dur * 1000);
    };
    loop();
  }

  if (style === 'lofi') {
    const bpm = Math.round(rand(68, 80));
    const beat = 60 / bpm;
    crackle();
    const bed = noise(); bed.loop = true;
    const bedF = ctx.createBiquadFilter(); bedF.type = 'lowpass'; bedF.frequency.value = 900;
    const bedG = ctx.createGain(); bedG.gain.value = 0.015;
    bed.connect(bedF).connect(bedG).connect(drumBus); bed.start(); nodes.push(bed);
    let bar = 0;
    const loop = () => {
      const now = ctx.currentTime + 0.1;
      const notes = nextChord();
      // 2 mesures par accord
      for (let b = 0; b < 8; b++) {
        const t = now + b * beat;
        const swing = (b % 2) * beat * 0.04;
        if (b % 4 === 0 || (b % 4 === 2 && Math.random() < 0.35)) kick(t);
        if (b % 4 === 1 || b % 4 === 3) snare(t + swing);
        hat(t, 0.045); hat(t + beat / 2 + beat * 0.08, Math.random() < 0.8 ? 0.03 : 0);
      }
      // accords d'Rhodes feutré
      notes.forEach((n) => key(n + 12, now + rand(0, 0.03), 0.055, beat * 3.8, true));
      notes.forEach((n) => key(n + 12, now + beat * 4 + rand(0, 0.03), 0.045, beat * 3.5, true));
      key(notes[0] - 12, now, 0.12, beat * 3);
      key(notes[0] - 12, now + beat * 4, 0.1, beat * 3);
      if (Math.random() < 0.5) key(scaleNote(degree + pick([2, 4, 7, 9]), 2), now + beat * pick([1.5, 2.5, 5.5, 6.5]), 0.04, 2, true);
      bar += 2;
      at(loop, beat * 8 * 1000);
    };
    loop();
  }

  return {
    stop() {
      stopped = true;
      timers.forEach(clearTimeout); timers.clear();
      setTimeout(() => nodes.forEach((n) => { try { n.stop?.(); } catch { /* */ } try { n.disconnect(); } catch { /* */ } }), 6000);
    },
    nodes,
  };
}
