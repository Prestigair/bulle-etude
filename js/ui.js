// Petits outils d'interface partagés.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

export function setTitle(t) { $('#page-title').textContent = t; }

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// Modale simple. `build(el, close)` remplit le contenu. Retourne une promesse résolue à la fermeture.
export function modal(html, setup, { dismissable = true } = {}) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    const close = (value) => { back.remove(); resolve(value); };
    if (dismissable) back.addEventListener('click', (e) => { if (e.target === back) close(null); });
    root.appendChild(back);
    setup?.(back.querySelector('.modal'), close);
    const first = back.querySelector('input, textarea, select');
    if (first && !first.dataset.noautofocus) setTimeout(() => first.focus(), 50);
  });
}

export function confirmBox(message, { ok = 'Oui', cancel = 'Annuler', danger = false } = {}) {
  return modal(
    `<h3>${esc(message)}</h3><div class="actions"><button class="btn ghost" data-a="no">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(ok)}</button></div>`,
    (m, close) => {
      m.querySelector('[data-a=no]').onclick = () => close(false);
      m.querySelector('[data-a=yes]').onclick = () => close(true);
    }
  );
}

export function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, '0')}`;
  return `${m} min`;
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtDate(ts, opts = { day: 'numeric', month: 'short' }) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('fr-CA', opts);
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((d - today) / 86400000);
}

// Réduit une photo (cahier, feuille) pour l'envoyer au coach sans exploser les coûts.
export async function downscaleImage(file, maxSide = 1568, quality = 0.82) {
  const bmp = await createImageBitmap(file).catch(() => null);
  let w, h, src;
  if (bmp) { w = bmp.width; h = bmp.height; src = bmp; }
  else {
    src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
    w = src.naturalWidth; h = src.naturalHeight;
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// Bip doux (fin de période) généré, pas de fichier son requis.
export function chime(times = 2) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = i % 2 ? 660 : 880;
      const t = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + 1);
    }
    setTimeout(() => ctx.close(), 2000);
  } catch { /* ignore */ }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
