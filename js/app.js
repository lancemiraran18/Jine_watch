const app = $('#app'), search = $('#search');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let videos, player, autostart = false, pending;

const page = () => location.hash.split('/')[1] || '';
const matches = v => v.title.toLowerCase().includes(search.value.trim().toLowerCase());
const thumb = v => `<span class="thumb"><span class="clover">${CLOVER}</span><img src="${Drive.thumb(v.file_id)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></span>`;
const info = v => `<b>${esc(v.title)}</b><span class="meta">${label(v)}</span>`;
const card = v => `<a class="card" href="#/watch/${v.id}">${thumb(v)}<span class="info">${info(v)}</span></a>`;
const blank = (title, text) => { app.innerHTML = `<div class="empty"><span class="clover">${CLOVER}</span><h2>${title}</h2><p>${text}</p></div>`; };
const noResults = () => blank('No spell found', `No title matches “${esc(search.value)}”. Press Esc or clear the search to see everything.`);

function home() {
  if (!videos.length) return blank('The grimoire is empty', 'New videos appear here as soon as they are published.');
  const list = videos.filter(matches), h = videos[0];
  if (!list.length) return noResults();
  const hero = `<section class="hero"><img src="${Drive.thumb(h.file_id, 1600)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">
    <div><h1>${esc(h.title)}</h1><p class="meta">${label(h)}</p><p class="clamp">${esc(h.description)}</p><a class="btn red" href="#/watch/${h.id}">Watch now</a></div></section>`;
  app.innerHTML = (search.value.trim() ? '' : hero) + `<h2>${search.value.trim() ? 'Search results' : 'All videos'}</h2><div class="grid">${list.map(card).join('')}</div>`;
}

const sameTitle = (a, b) => a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
function watch(id, start) {
  const i = videos.findIndex(v => v.id === id), v = videos[i];
  if (!v) return blank('Video not found', 'It may have been removed. <a href="#/">See all videos</a>');
  // following episode of the same title, otherwise the next different video in the list
  const order = x => (x.season ?? 0) * 100000 + (x.episode ?? 0);
  const series = videos.filter(x => sameTitle(x, v)).sort((a, b) => order(a) - order(b));
  const next = series[series.indexOf(v) + 1] || videos.slice(i + 1).find(x => !sameTitle(x, v));
  const queue = [next, ...videos.slice(i + 1), ...videos.slice(0, i)].filter((x, n, all) => x && all.indexOf(x) === n).slice(0, 10);
  app.innerHTML = `<div class="watch"><section>
    <div class="player" tabindex="0"></div>
    <h1>${esc(v.title)}</h1><p class="meta">${label(v)}</p>
    <div class="row"><button class="btn red" id="dl">Download</button><a class="btn" href="${Drive.view(v.file_id)}" target="_blank" rel="noopener">Open in Drive</a><label><input type="checkbox" id="auto"> Autoplay next</label></div>
    <p class="desc">${esc(v.description)}</p></section>
    <aside class="list"><h2>Up Next</h2>${queue.map(card).join('') || '<p>Nothing else yet.</p>'}</aside></div>`;
  $('#dl').onclick = () => download(v);
  $('#auto').checked = store.get('autoplay', false);
  $('#auto').onchange = e => { store.set('autoplay', e.target.checked); if (!e.target.checked) player.cancel(); };
  player = mountPlayer($('.player'), v, { next, autostart: start, go: n => { autostart = true; location.hash = '#/watch/' + n.id; } });
}

function download({ id, file_id, title, season, episode }) {
  store.set('downloads', [{ id, file_id, title, season, episode }, ...store.get('downloads', []).filter(x => x.id !== id)]);
  window.open(Drive.download(file_id), '_blank', 'noopener');
}

function downloads() {
  const all = store.get('downloads', []), list = all.filter(matches);
  if (!all.length) return blank('No downloads yet', 'Videos you download on this device show up here. <a href="#/">Pick one</a>');
  if (!list.length) return noResults();
  app.innerHTML = `<h2>Downloads</h2><div class="grid">${list.map(v => `<article class="card">${thumb(v)}<div class="info">${info(v)}
    <div class="row"><a class="btn" href="#/watch/${esc(v.id)}">Watch</a><button class="btn" data-re="${esc(v.id)}">Re-download</button><button class="btn" data-rm="${esc(v.id)}">Remove</button></div></div></article>`).join('')}</div>`;
}
app.onclick = e => {
  const { re, rm } = e.target.dataset;
  if (re) download(store.get('downloads', []).find(x => x.id === re));
  if (rm) { store.set('downloads', store.get('downloads', []).filter(x => x.id !== rm)); downloads(); }
};

function render() {
  clearTimeout(pending);
  player?.destroy(); player = null;
  const start = autostart; autostart = false;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', (a.hash === '#/downloads') === (page() === 'downloads')));
  if (page() === 'downloads') return downloads();
  if (!videos) return app.innerHTML = `<div class="grid">${'<div class="skel"></div>'.repeat(8)}</div>`;
  if (page() === 'watch') return watch(location.hash.split('/')[2], start);
  home();
}

async function load() {
  const { data, error } = await db.from('videos').select(FIELDS).order('created_at', { ascending: false });
  if (error) {
    if (!videos && page() !== 'downloads') blank('The grimoire won’t open', 'Check your connection, then <a href="" onclick="location.reload();return false">try again</a>.');
    return;
  }
  const first = !videos, changed = JSON.stringify(data) !== JSON.stringify(videos);
  videos = data;
  if (first || (changed && !player)) render(); // never restart a video that is playing
}

addEventListener('hashchange', () => {
  player?.destroy(); player = null;
  const slash = $('#slash');
  slash.classList.remove('go'); void slash.offsetWidth; slash.classList.add('go');
  clearTimeout(pending);
  pending = setTimeout(() => { render(); scrollTo(0, 0); }, calm ? 0 : 220);
});
search.oninput = () => { if (page() === 'watch') location.hash = '#/'; else render(); };
addEventListener('keydown', e => {
  if (e.key === 'Escape' && (search.value || e.target === search)) {
    search.value = ''; search.blur();
    if (page() !== 'watch') render();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input:not([type=range]):not([type=checkbox]),textarea,select')) return;
  if (e.key === '/') { e.preventDefault(); search.focus(); }
  else player?.key(e);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, 60000);

if (!calm) for (let i = 0; i < 22; i++) {
  const p = document.createElement('i');
  p.className = 'p';
  p.style.cssText = `left:${Math.random() * 100}%;animation-delay:-${Math.random() * 16}s;animation-duration:${9 + Math.random() * 9}s`;
  document.body.append(p);
}
render();
load();
