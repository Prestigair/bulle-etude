// Onglet « Sons » : catalogue par catégories, volume, listes de lecture, import de tes fichiers.
import * as store from './store.js';
import * as sounds from './sounds.js';
import { esc, $, $$, setTitle, toast, modal, confirmBox } from './ui.js';

let cat = 'pluie';
let viewEl = null;

export function render(el) {
  viewEl = el;
  setTitle('Sons');
  const d = store.get();
  const st = sounds.state();
  const list = sounds.allSounds().filter((s) => s.cat === cat);

  el.innerHTML = `
    <div class="card tight">
      <div class="row">
        <span>🔈</span><input type="range" id="s-vol" min="0" max="1" step="0.01" value="${d.settings.volume}" class="grow" aria-label="Volume"><span>🔊</span>
      </div>
      ${st.sound ? `<div class="row between" style="margin-top:6px"><span class="small">${st.playing ? 'En lecture' : 'En pause'} : <b>${esc(st.sound.name)}</b>${st.playlist ? ` · liste « ${esc(st.playlist.name)} » (${st.playlist.index + 1}/${st.playlist.total})` : ''}</span><button class="btn sm ghost" id="s-stop">Arrêter</button></div>` : ''}
    </div>

    <div class="chips" id="s-cats">${sounds.CATEGORIES.map((c) => `<span class="chip ${c.id === cat ? 'active' : ''}" data-cat="${c.id}">${esc(c.name)}</span>`).join('')}</div>

    ${cat === 'ondes' ? '<p class="banner info small">Les ondes binaurales ne marchent qu’avec des écouteurs : chaque oreille reçoit une fréquence différente. Les effets sur la concentration varient selon les gens, teste ce qui marche pour toi.</p>' : ''}
    ${cat === 'musique' ? '<p class="banner info small">Le catalogue de musique sous licence et les pistes IA arrivent plus tard. En attendant, importe tes propres fichiers dans « Mes fichiers ».</p>' : ''}

    <div class="sound-grid" style="margin-top:10px">
      ${list.map((s) => `
        <div class="sound ${st.sound?.id === s.id ? 'playing' : ''} ${s.remote ? 'locked' : ''}" data-sound="${s.id}">
          ${s.remote ? '<span class="pill badge">Bientôt</span>' : st.sound?.id === s.id ? `<span class="pill ok badge">${st.playing ? '▶' : '⏸'}</span>` : ''}
          <span class="emoji">${s.emoji}</span>
          <div><div class="name">${esc(s.name)}</div><div class="desc">${esc(s.desc)}</div></div>
        </div>`).join('')}
      ${cat === 'mes' ? `<label class="sound" style="align-items:center;justify-content:center;text-align:center;margin:0;color:var(--text)"><span class="emoji">＋</span><span class="name">Importer un son</span><span class="desc">mp3, m4a, wav…</span><input type="file" id="s-import" accept="audio/*" multiple hidden></label>` : ''}
    </div>

    <div class="row between"><h2>Mes listes de lecture</h2><button class="btn sm" id="s-new-pl">+ Liste</button></div>
    ${d.playlists.length ? d.playlists.map((p) => `
      <div class="card tight">
        <div class="row between">
          <div class="grow"><b>${esc(p.name)}</b><div class="muted small">${p.items.map((i) => esc(sounds.soundById(i.soundId)?.name || '?') + ` (${i.minutes} min)`).join(' → ')}</div></div>
          <button class="btn sm primary" data-play-pl="${p.id}">▶</button>
          <button class="icon-btn" data-edit-pl="${p.id}" aria-label="Modifier">✎</button>
        </div>
      </div>`).join('') : '<p class="muted small">Enchaîne plusieurs sons, ex. : 25 min de pluie puis 25 min d’ondes bêta. Tu pourras la choisir en créant une séance.</p>'}
  `;

  $('#s-vol').oninput = (e) => sounds.setVolume(+e.target.value);
  $('#s-stop')?.addEventListener('click', () => { sounds.stop(); render(el); });
  $$('[data-cat]', el).forEach((c) => c.onclick = () => { cat = c.dataset.cat; render(el); });
  $$('[data-sound]', el).forEach((c) => c.onclick = async () => {
    const s = sounds.soundById(c.dataset.sound);
    if (s.remote) { toast('Ce son arrive avec le catalogue sous licence.'); return; }
    const cur = sounds.state();
    if (cur.sound?.id === s.id) sounds.toggle(); else await sounds.play(s.id);
    render(el);
  });
  $('#s-import')?.addEventListener('change', async (e) => {
    for (const f of e.target.files) {
      const blobId = await store.putBlob(f);
      store.update((d2) => { d2.customSounds.push({ id: 'file-' + store.uid(), name: f.name.replace(/\.[^.]+$/, ''), blobId }); });
    }
    toast('Ajouté à Mes fichiers');
    render(el);
  });
  $('#s-new-pl').onclick = () => editPlaylist();
  $$('[data-play-pl]', el).forEach((b) => b.onclick = () => { sounds.playPlaylist(d.playlists.find((p) => p.id === b.dataset.playPl)); render(el); });
  $$('[data-edit-pl]', el).forEach((b) => b.onclick = () => editPlaylist(d.playlists.find((p) => p.id === b.dataset.editPl)));
}

async function editPlaylist(pl = null) {
  const avail = sounds.allSounds().filter((s) => !s.remote);
  const items = pl ? pl.items.map((i) => ({ ...i })) : [];
  const draw = (m) => {
    m.querySelector('#pl-items').innerHTML = items.length ? items.map((it, i) => `
      <div class="task"><span class="task-text">${esc(sounds.soundById(it.soundId)?.name || '?')}</span>
      <input type="number" min="1" value="${it.minutes}" data-min="${i}" style="width:70px"> min
      <button class="icon-btn" data-rm="${i}">✕</button></div>`).join('') : '<p class="muted small">Ajoute des sons ci-dessous.</p>';
    m.querySelectorAll('[data-min]').forEach((x) => x.onchange = () => { items[+x.dataset.min].minutes = Math.max(1, +x.value || 1); });
    m.querySelectorAll('[data-rm]').forEach((x) => x.onclick = () => { items.splice(+x.dataset.rm, 1); draw(m); });
  };
  const res = await modal(`
    <h3>${pl ? 'Modifier la liste' : 'Nouvelle liste de lecture'}</h3>
    <label for="pl-name">Nom</label><input id="pl-name" value="${esc(pl?.name || '')}" placeholder="ex. : Grosse soirée d’étude">
    <label>Sons (joués en boucle dans l’ordre)</label>
    <div id="pl-items"></div>
    <div class="row" style="margin-top:8px">
      <select id="pl-add" class="grow">${sounds.CATEGORIES.map((c) => {
        const xs = avail.filter((s) => s.cat === c.id);
        return xs.length ? `<optgroup label="${esc(c.name)}">${xs.map((s) => `<option value="${s.id}">${s.emoji} ${esc(s.name)}</option>`).join('')}</optgroup>` : '';
      }).join('')}</select>
      <button class="btn sm" id="pl-add-btn">Ajouter</button>
    </div>
    <div class="actions">${pl ? '<button class="btn danger" data-a="del">Supprimer</button>' : '<button class="btn ghost" data-a="no">Annuler</button>'}<button class="btn primary" data-a="ok">Enregistrer</button></div>`,
  (m, close) => {
    draw(m);
    m.querySelector('#pl-add-btn').onclick = () => { items.push({ soundId: m.querySelector('#pl-add').value, minutes: 25 }); draw(m); };
    m.querySelector('[data-a=no]')?.addEventListener('click', () => close(null));
    m.querySelector('[data-a=del]')?.addEventListener('click', async () => {
      if (await confirmBox('Supprimer cette liste ?', { ok: 'Supprimer', danger: true })) close({ delete: true });
    });
    m.querySelector('[data-a=ok]').onclick = () => {
      const name = m.querySelector('#pl-name').value.trim();
      if (!name || !items.length) { toast('Donne un nom et ajoute au moins un son'); return; }
      close({ name, items });
    };
  });
  if (!res) return;
  store.update((d) => {
    if (res.delete) { d.playlists = d.playlists.filter((p) => p.id !== pl.id); return; }
    if (pl) Object.assign(d.playlists.find((p) => p.id === pl.id), res);
    else d.playlists.push({ id: store.uid(), ...res });
  });
  render(viewEl);
}
