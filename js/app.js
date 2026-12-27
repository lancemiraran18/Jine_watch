const app = $('#app'), search = $('#search');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let videos, player, trailer, autostart = false, pending;

// Official Crunchyroll trailers. To add one, put its YouTube video ID and a name here.
const TRAILERS = [['9QyiEgv33z4', 'Season 2, trailer 3'], ['BwdMT-OiARI', 'Season 2, trailer 2'], ['Ln_imebEmAQ', 'Season 2, trailer 1']];
const ytThumb = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
let ytApi;
const loadYT = () => ytApi ||= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = resolve;
  const script = document.createElement('script');
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => { ytApi = null; script.remove(); reject(); };
  document.head.append(script);
});

// Autoplays muted. Text sits beside the video because YouTube forbids overlays on its player.
function mountTrailers(box) {
  let n = 0, yt, frame, ready = false, sound = false, seen = true, off = false, dead = false, failed = 0;
  let wanted = !calm && !navigator.connection?.saveData;
  box.innerHTML = `<section class="billboard" aria-label="Black Clover trailers">
    <div class="stage"><button type="button" class="still" data-t="start" aria-label="Play trailer"><img src="${ytThumb(TRAILERS[0][0])}" alt="">${icon('play')}</button></div>
    <div class="pitch"><h1>Black Clover</h1><p class="meta"></p><div class="row"><a class="btn red" data-t="latest" hidden>Watch latest</a><button type="button" class="btn" data-t="toggle"></button><button type="button" class="btn" data-t="sound"></button></div></div>
  </section>
  <div class="reel">${TRAILERS.map(([id, name], i) => `<button type="button" data-n="${i}"><img src="${ytThumb(id)}" alt="" loading="lazy"><span>${name}</span></button>`).join('')}</div>`;
  const q = x => box.querySelector(x), stage = q('.stage');

  const update = () => {
    q('.meta').textContent = TRAILERS[n][1];
    q('[data-t=toggle]').textContent = wanted ? 'Pause' : 'Play';
    q('[data-t=sound]').textContent = sound ? 'Mute' : 'Unmute';
    box.querySelectorAll('[data-n]').forEach((b, i) => b.setAttribute('aria-current', i === n));
    if (!ready) return;
    sound ? yt.unMute() : yt.mute();
    wanted && seen && !off && !document.hidden ? yt.playVideo() : yt.pauseVideo();
  };
  const start = async () => {
    wanted = true;
    update();
    if (frame) return;
    frame = document.createElement('iframe');
    frame.title = 'Black Clover trailer';
    frame.allow = 'autoplay; encrypted-media';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = `https://www.youtube.com/embed/${TRAILERS[n][0]}?enablejsapi=1&autoplay=1&mute=1&controls=0&playsinline=1&rel=0&origin=${location.origin}`;
    stage.replaceChildren(frame);
    const first = n;
    try { await loadYT(); } catch { return; }
    if (dead) return;
    yt = new YT.Player(frame, { events: {
      onReady: () => { ready = true; if (n !== first) yt.loadVideoById(TRAILERS[n][0]); update(); },
      onStateChange: e => { if (e.data === YT.PlayerState.PLAYING) failed = 0; if (e.data === YT.PlayerState.ENDED) show(n + 1); },
      onError: () => { if (++failed < TRAILERS.length) show(n + 1); }
    } });
  };
  const show = i => {
    n = i % TRAILERS.length;
    if (ready) yt.loadVideoById(TRAILERS[n][0]);
    update();
  };

  box.onclick = e => {
    const el = e.target.closest('[data-t],[data-n]');
    if (!el) return;
    const { t, n: pick } = el.dataset;
    if (pick !== undefined) { wanted = true; if (frame) show(Number(pick)); else { n = Number(pick); start(); } }
    else if (t === 'start') start();
    else if (t === 'toggle') { if (wanted && frame) { wanted = false; update(); } else start(); }
    else if (t === 'sound') { sound = !sound; if (frame) update(); else start(); }
  };
  // play only while more than half of the video is on screen
  const watcher = new IntersectionObserver(([e]) => { seen = e.intersectionRatio > .5; update(); }, { threshold: [0, .51] });
  watcher.observe(stage);
  document.addEventListener('visibilitychange', update);
  if (wanted) start(); else update();

  return {
    hide(flag) { box.hidden = off = flag; update(); },
    latest(v) { const a = q('[data-t=latest]'); a.hidden = !v; if (v) a.href = '#/watch/' + v.id; },
    destroy() { dead = true; ready = false; watcher.disconnect(); document.removeEventListener('visibilitychange', update); yt?.destroy(); }
  };
}

const page = () => location.hash.split('/')[1] || '';
const matches = v => found(v, search.value);
search.placeholder = 'Title, episode name or ep 5';
search.setAttribute('aria-label', 'Search by title or episode');
const thumb = v => `<span class="thumb"><span class="clover">${CLOVER}</span><img src="${Drive.thumb(v.file_id)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></span>`;
const info = v => `<b>${esc(v.title)}</b><span class="meta">${esc(label(v))}</span>`;
const card = v => `<a class="card" href="#/watch/${v.id}">${thumb(v)}<span class="info">${info(v)}</span></a>`;
const blank = (title, text, el = app) => { el.innerHTML = `<div class="empty"><span class="clover">${CLOVER}</span><h2>${title}</h2><p>${text}</p></div>`; };
const noResults = el => blank('No spell found', `Nothing matches “${esc(search.value)}”. Try a title, an episode name or “ep 5”. Press Esc or clear the search to see everything.`, el);
const skeletons = () => `<div class="grid">${'<div class="skel"></div>'.repeat(8)}</div>`;

function home() {
  if (!trailer) {
    app.innerHTML = '<div id="billboard"></div><div id="shelf"></div>';
    trailer = mountTrailers($('#billboard'));
  }
  const shelf = $('#shelf'), term = search.value.trim();
  trailer.hide(!!term);
  trailer.latest(videos?.[0]);
  if (!videos) return shelf.innerHTML = skeletons();
  if (!videos.length) return blank('The grimoire is empty', 'New videos appear here as soon as they are published.', shelf);
  const list = videos.filter(matches);
  if (!list.length) return noResults(shelf);
  shelf.innerHTML = `<h2>${term ? 'Search results' : 'All videos'}</h2><div class="grid">${list.map(card).join('')}</div>`;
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
    <h1>${esc(v.title)}</h1><p class="meta">${esc(label(v))}</p>
    <div class="row"><button class="btn red" id="dl">Download</button>${isURL(v.file_id) && !isIA(v.file_id) ? '' : `<a class="btn" href="${Drive.view(v.file_id)}" target="_blank" rel="noopener">${isIA(v.file_id) ? 'Open on Internet Archive' : 'Open in Drive'}</a>`}<label><input type="checkbox" id="auto"> Autoplay next</label></div>
    <p class="desc">${esc(v.description)}</p></section>
    <aside class="list"><h2>Up Next</h2>${queue.map(card).join('') || '<p>Nothing else yet.</p>'}</aside></div>`;
  $('#dl').onclick = () => download(v);
  $('#auto').checked = store.get('autoplay', false);
  $('#auto').onchange = e => { store.set('autoplay', e.target.checked); if (!e.target.checked) player.cancel(); };
  player = mountPlayer($('.player'), v, { next, autostart: start, go: n => { autostart = true; location.hash = '#/watch/' + n.id; } });
}

function download({ id, file_id, title, season, episode, episode_title }) {
  store.set('downloads', [{ id, file_id, title, season, episode, episode_title }, ...store.get('downloads', []).filter(x => x.id !== id)]);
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
  if (page() !== 'downloads' && page() !== 'watch') return home();
  trailer?.destroy(); trailer = null;
  if (page() === 'downloads') return downloads();
  if (!videos) return app.innerHTML = skeletons();
  watch(location.hash.split('/')[2], start);
}

async function load() {
  const { data, error } = await db.from('videos').select(FIELDS).order('created_at', { ascending: false });
  if (error) {
    if (!videos && page() !== 'downloads') blank('The grimoire won’t open', 'Check your connection, then <a href="" onclick="location.reload();return false">try again</a>.', $('#shelf') || app);
    return;
  }
  const first = !videos, changed = JSON.stringify(data) !== JSON.stringify(videos);
  videos = data;
  if (first || (changed && !player)) render(); // never restart a video that is playing
}

addEventListener('hashchange', () => {
  player?.destroy(); player = null;
  trailer?.destroy(); trailer = null;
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
