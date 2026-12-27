// One line-icon set, 24px grid
const ICONS = {
  play: 'M6 4l14 8-14 8z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  next: 'M5 4l10 8-10 8zM19 5v14',
  sound: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
  muted: 'M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6',
  cc: 'M3 5h18v14H3zM7 11h3M13 11h4M7 15h5M15 15h2',
  full: 'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5',
  back: 'M11 17l-5-5 5-5M18 17l-5-5 5-5',
  fwd: 'M13 7l5 5-5 5M6 7l5 5-5 5',
  settings: 'M4 7h10M18 7h2M14 5v4M4 17h4M12 17h8M8 15v4',
  pip: 'M3 5h18v14H3zM12 12h6v4h-6z',
  wide: 'M2 7h20v10H2z'
};
const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// Custom player. Returns { key, cancel, destroy }.
function mountPlayer(box, v, { next, go, autostart } = {}) {
  let idleTimer, countTimer, wasIdle, saved = 0, dead = false, subs, subUrl;
  box.classList.add('loading');
  const sources = [['orig', v.file_id, 'Original'], ['720', v.file_720, '720p'], ['480', v.file_480, '480p']].filter(x => x[1]);
  let cur = sources.find(x => x[0] === store.get('quality', 'orig')) || sources[0], resume = null, noteTimer, backup = false, repack = null, tried = false, problem = '';
  const source = id => (backup ? Drive.backup : Drive.stream)(id);
  const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const btn = (a, name, text, cls = '') => `<button type="button" data-a="${a}" class="${cls}" aria-label="${text}" title="${text}">${icon(name)}</button>`;
  const opts = (list, on) => list.map(([val, text]) => `<option value="${val}" ${val == on ? 'selected' : ''}>${text}</option>`).join('');
  box.innerHTML = `
    <video playsinline preload="metadata" poster="${Drive.thumb(v.file_id, 1280)}" src="${Drive.stream(cur[1])}"></video>
    <div class="subs"><span hidden></span></div>
    <div class="subs top"><span hidden></span></div>
    <div class="spin" hidden></div>
    <div class="mid">${btn('back', 'back', 'Back 10 seconds')}${btn('play', 'play', 'Play or pause')}${btn('fwd', 'fwd', 'Forward 10 seconds')}</div>
    <p class="note" role="status" hidden></p>
    <button type="button" class="btn skip" data-a="intro" hidden>Skip intro</button>
    <div class="menu" hidden>
      <label>Quality <select data-s="quality">${opts(sources.map(x => [x[0], x[2]]), cur[0])}</select></label>
      <label>Speed <select data-s="rate">${opts(rates.map(r => [r, r + 'x']), store.get('rate', 1))}</select></label>
      <fieldset class="subset" hidden><legend>Subtitles</legend>
        <div class="sync">
          <b>Sync: <output></output></b>
          <p>Pause as someone starts a line, then tap that line. If it drifts later, do it again there.</p>
          <div class="lines"></div>
          <div class="nudge">${[-0.5, -0.1, 0.1, 0.5].map(d => `<button type="button" class="btn" data-nudge="${d}">${d > 0 ? '+' : ''}${d}s</button>`).join('')}</div>
        </div>
        <label>Size <select data-s="size">${opts([[0.75, 'Small'], [1, 'Normal'], [1.35, 'Large'], [1.75, 'Extra large']], 1)}</select></label>
        <label>Text color <input type="color" data-s="color"></label>
        <label>Background <input type="range" data-s="bg" min="0" max="100" step="5"></label>
        <label>Edge <select data-s="edge">${opts([['shadow', 'Shadow'], ['outline', 'Outline'], ['none', 'None']])}</select></label>
        <label>Font <select data-s="font">${opts([['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']])}</select></label>
        <label>Height <input type="range" data-s="pos" min="2" max="80"></label>
        <button type="button" class="btn" data-a="reset">Reset subtitles</button>
      </fieldset>
      <button type="button" class="btn" data-a="menu">Done</button>
    </div>
    <div class="controls">
      <input class="seek" type="range" min="0" max="1000" value="0" aria-label="Seek">
      <div class="buf"><i></i></div>
      <div class="bar">
        ${btn('play', 'play', 'Play or pause (k)', 'fine')}${btn('back', 'back', 'Back 10 seconds (j)', 'fine')}${btn('fwd', 'fwd', 'Forward 10 seconds (l)', 'fine')}
        ${next ? btn('next', 'next', 'Next video (n)') : ''}
        <span class="time">0:00 / 0:00</span>
        ${btn('mute', 'sound', 'Mute (m)')}
        <input class="vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">
        <button type="button" data-a="cc" aria-label="Subtitles" title="Subtitles (c)" aria-pressed="true" hidden>${icon('cc')}</button>
        ${btn('menu', 'settings', 'Settings')}
        ${document.pictureInPictureEnabled ? btn('pip', 'pip', 'Picture in picture (p)') : ''}
        ${btn('theater', 'wide', 'Theater mode (t)')}
        ${btn('full', 'full', 'Fullscreen (f)')}
      </div>
    </div>
    <div class="overlay" hidden></div>`;
  const q = s => box.querySelector(s);
  const vid = q('video'), seek = q('.seek'), over = q('.overlay'), menu = q('.menu');

  const fmt = t => {
    t = Math.floor(t || 0);
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0');
  };
  const wake = () => {
    box.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!vid.paused && menu.hidden && !q('.controls :focus-visible')) box.classList.add('idle'); }, 2500);
  };
  const cancel = () => { clearInterval(countTimer); over.hidden = true; };
  const toggle = () => vid.paused ? vid.play().catch(() => {}) : vid.pause();
  const skip = d => { vid.currentTime = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + d)); };
  const mute = () => { vid.muted = !vid.muted; };
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
    else vid.webkitEnterFullscreen?.(); // iPhone
  };

  // Subtitles are drawn by the page from the video clock, so they stay in step in every browser.
  const DEFAULTS = { size: 1, color: '#ffffff', bg: 50, edge: 'shadow', font: 'sans', pos: 6 };
  let look = { ...DEFAULTS, ...store.get('subs', {}) }, ccOn = true, native = false, nativeTrack, frame, shown;
  let cues = [], sync = { rate: 1, shift: 0 }, subKey;
  const layers = [...box.querySelectorAll('.subs')];
  const toVideo = t => t * sync.rate + sync.shift;
  const toSub = t => (t - sync.shift) / sync.rate;
  const plain = text => new VTTCue(0, 1, text).getCueAsHTML();
  const paint = () => {
    const t = toSub(vid.currentTime);
    const active = ccOn && !native ? cues.filter(c => c.start <= t && t < c.end) : [];
    const sample = !active.length && cues.length > 0 && !native && !menu.hidden;
    const now = `${active.map(c => c.n)} ${sample}`;
    if (now === shown) return;
    shown = now;
    layers.forEach((layer, i) => {
      // the second layer is the top one, for signs in .ass files
      const line = layer.firstElementChild, mine = active.filter(c => c.top === !!i);
      line.replaceChildren(...mine.flatMap((c, n) => n ? ['\n', plain(c.text)] : [plain(c.text)]));
      if (!i && sample) line.textContent = 'Subtitle preview';
      line.hidden = !line.textContent;
    });
  };
  const tick = () => { paint(); frame = requestAnimationFrame(tick); };
  const restyle = () => {
    const css = { size: look.size, color: look.color, bg: look.bg / 100, pos: look.pos + '%' };
    layers.forEach(layer => {
      for (const k in css) layer.style.setProperty('--' + k, css[k]);
      Object.assign(layer.dataset, { edge: look.edge, font: look.font });
    });
    menu.querySelectorAll('.subset [data-s]').forEach(el => { el.value = look[el.dataset.s]; });
  };
  // picture in picture and iPhone fullscreen show only the browser's own subtitles
  const applyCC = () => {
    q('[data-a=cc]').setAttribute('aria-pressed', ccOn);
    if (nativeTrack) nativeTrack.mode = 'disabled';
    if (!native || !ccOn || !cues.length) return paint();
    nativeTrack ||= vid.addTextTrack('subtitles', 'Subtitles', 'en');
    nativeTrack.mode = 'hidden'; // cues can only be changed while the track is enabled
    [...nativeTrack.cues].forEach(c => nativeTrack.removeCue(c));
    for (const c of cues) {
      const cue = new VTTCue(Math.max(0, toVideo(c.start)), Math.max(0, toVideo(c.end)), c.text);
      if (c.top) cue.line = 0;
      nativeTrack.addCue(cue);
    }
    nativeTrack.mode = 'showing';
    paint();
  };
  const showSync = () => {
    const { shift, rate } = sync;
    q('output').textContent = Math.abs(shift) < 0.05 && rate === 1 ? 'as uploaded'
      : `${Math.abs(shift).toFixed(1)}s ${shift < 0 ? 'sooner' : 'later'}${rate === 1 ? '' : ', drift fixed'}`;
  };
  const setSync = next => {
    sync = next;
    if (v.id) store.set('sync:' + v.id, { ...sync, key: subKey });
    showSync();
    applyCC();
  };
  const nudge = d => setSync({ ...sync, shift: sync.shift + d, time: sync.time + d });
  const cc = () => { ccOn = !ccOn; applyCC(); };
  const reset = () => { look = { ...DEFAULTS }; store.set('subs', look); restyle(); setSync({ rate: 1, shift: 0 }); };
  for (const [type, on] of [['enterpictureinpicture', true], ['leavepictureinpicture', false], ['webkitbeginfullscreen', true], ['webkitendfullscreen', false]])
    vid.addEventListener(type, () => { native = on; applyCC(); });
  // every line is listed, scrolled to the current spot, and stays still while you aim
  const listLines = () => {
    const list = q('.lines');
    list.innerHTML = cues.map(c => `<button type="button" data-line="${c.n}">${new Date(c.start * 1000).toISOString().slice(11, 19)} ${esc(plain(c.text).textContent)}</button>`).join('');
    const current = cues.findIndex(c => c.end > toSub(vid.currentTime));
    list.scrollTop = list.children[Math.max(0, current - 1)]?.offsetTop ?? 0;
  };
  const showMenu = open => { menu.hidden = !open; if (open) listLines(); paint(); };
  menu.onclick = e => {
    const { line, nudge: step } = e.target.closest('[data-line],[data-nudge]')?.dataset ?? {};
    if (line) setSync(syncFrom(sync, cues[line].start, vid.currentTime));
    if (step) nudge(Number(step));
  };
  restyle();
  tick();
  const warn = text => {
    const note = q('.note');
    note.textContent = text;
    note.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { note.hidden = true; }, 8000);
  };
  const drop = () => { repack?.stop(); repack = null; };

  const intro = v.intro_at;
  // shortcut: assumes a 90 s opening, add an intro_end column if some differ.
  const skipIntro = () => { vid.currentTime = intro + 90; };
  const pip = () => document.pictureInPictureElement ? document.exitPictureInPicture() : vid.requestPictureInPicture?.().catch(() => {});
  const theater = () => box.closest('.watch')?.classList.toggle('theater');
  const volume = d => { vid.volume = Math.max(0, Math.min(1, vid.volume + d)); vid.muted = false; q('.vol').value = vid.volume; };
  const setRate = r => { vid.defaultPlaybackRate = vid.playbackRate = r; store.set('rate', r); q('[data-s=rate]').value = r; };
  const stepRate = d => setRate(rates[Math.max(0, Math.min(rates.length - 1, rates.indexOf(vid.playbackRate) + d))]);
  const setQuality = key => {
    resume ||= { at: vid.currentTime, play: !vid.paused };
    cur = sources.find(x => x[0] === key) || sources[0];
    q('[data-s=quality]').value = cur[0];
    drop();
    tried = false;
    vid.src = source(cur[1]);
  };
  vid.volume = store.get('volume', 1);
  q('.vol').value = vid.volume;
  vid.defaultPlaybackRate = vid.playbackRate = store.get('rate', 1);

  let touch = false, lastTap = 0, lastSide = 0;
  box.onpointerdown = e => { touch = e.pointerType !== 'mouse'; wasIdle = box.classList.contains('idle'); wake(); };
  box.onpointermove = box.onfocusin = wake;
  box.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a !== 'menu' && !e.target.closest('.menu') && !menu.hidden) showMenu(false);
    if (a) ({ play: toggle, mute, full, cc, next: () => go(next), back: () => skip(-10), fwd: () => skip(10), intro: skipIntro, pip, theater, reset, menu: () => showMenu(menu.hidden) })[a]();
    else if (e.target !== vid) return;
    else if (!touch) { if (!wasIdle) toggle(); } // first tap on hidden controls only reveals them
    else {
      // touch: double tap on a side skips 10 s, single tap shows or hides the controls
      const r = box.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, side = x < .35 ? -1 : x > .65 ? 1 : 0;
      if (side && side === lastSide && e.timeStamp - lastTap < 350) skip(side * 10);
      else if (!wasIdle) box.classList.add('idle');
      lastTap = e.timeStamp; lastSide = side;
    }
  };
  box.ondblclick = e => { if (!touch && e.target === vid) full(); };
  vid.onplay = vid.onpause = () => {
    box.querySelectorAll('[data-a=play]').forEach(b => { b.innerHTML = icon(vid.paused ? 'play' : 'pause'); });
    if (!vid.paused) cancel();
    wake();
  };
  vid.onvolumechange = () => { q('[data-a=mute]').innerHTML = icon(vid.muted || !vid.volume ? 'muted' : 'sound'); store.set('volume', vid.volume); };
  vid.ontimeupdate = () => {
    q('[data-a=intro]').hidden = !(intro != null && vid.currentTime >= intro && vid.currentTime < intro + 90);
    seek.value = vid.currentTime / vid.duration * 1000 || 0;
    q('.time').textContent = `${fmt(vid.currentTime)} / ${fmt(vid.duration)}`;
    if (v.id && Math.abs(vid.currentTime - saved) > 3) store.set('pos:' + v.id, saved = vid.currentTime);
  };
  vid.onloadedmetadata = () => {
    box.classList.remove('loading');
    const at = resume?.at || store.get('pos:' + v.id, 0);
    if (at > 5 && at < vid.duration - 10) vid.currentTime = at;
    vid.ontimeupdate();
    if (resume ? resume.play : autostart) vid.play().catch(() => {});
    resume = null;
    if (cur[0] === 'orig' && vid.videoHeight) q('[data-s=quality] option').textContent = `Original (${vid.videoHeight}p)`;
  };
  vid.onprogress = () => { const b = vid.buffered; q('.buf i').style.width = (b.length ? b.end(b.length - 1) / vid.duration * 100 : 0) + '%'; };
  vid.onwaiting = () => { q('.spin').hidden = false; };
  vid.onplaying = vid.oncanplay = () => { q('.spin').hidden = true; };
  vid.onended = () => {
    if (v.id) store.set('pos:' + v.id, 0);
    if (!next || !store.get('autoplay', false)) return;
    let n = 5;
    over.hidden = false;
    over.innerHTML = `<h3>Next: ${esc(next.title)}</h3><p>${esc(label(next))}</p><p>Playing in <b>${n}</b></p><button type="button" class="btn">Cancel</button>`;
    over.querySelector('button').onclick = cancel;
    countTimer = setInterval(() => {
      if (--n) over.querySelector('b').textContent = n;
      else { cancel(); go(next); }
    }, 1000);
  };
  // The <video> tag couldn't open the link. Try, in order: repackaging it here (this is what plays .mkv),
  // Drive's download host, then Drive's preview player.
  vid.onerror = async () => {
    const failed = vid.error?.message;
    q('.spin').hidden = true;
    if (cur[0] !== 'orig') {
      warn(`${cur[2]} didn’t load. Playing the original.`);
      return setQuality('orig');
    }
    resume ||= { at: vid.currentTime, play: autostart || !vid.paused };
    if (!tried) {
      tried = true;
      try {
        const { repackage } = await import('/js/mkv.js');
        const started = await repackage(vid, Drive.stream(cur[1]), warn);
        if (dead) return started.stop();
        repack = started;
        return;
      } catch (e) {
        console.error(e);
        problem = e.message;
      }
    } else if (repack) problem = `This browser can’t decode this file (${repack.about}).`;
    if (dead) return;
    drop();
    // The API host can be blocked by an extension, a VPN or Google's rate limit, so try Drive's download host once
    if (!backup) { backup = true; vid.src = source(cur[1]); return; }
    let reason = '', why = `${problem || failed || 'This browser can’t play the file.'} A file with 8-bit H.264 video and AAC audio plays everywhere.`;
    try {
      const r = await fetch(Drive.stream(v.file_id), { headers: { Range: 'bytes=0-1' } });
      if (!r.ok) { const { error } = await r.json(); reason = error?.errors?.[0]?.reason || ''; why = `Google says: ${error?.message}`; }
      else r.body?.cancel();
    } catch { why = 'Google or a browser extension blocked the video. Turn off your ad blocker and VPN for this site, or try again in a few hours.'; }
    if (dead) return;
    box.classList.remove('loading', 'idle');
    box.innerHTML = /notFound|downloadQuotaExceeded|cannotDownload|fileNotDownloadable/.test(reason)
      ? `<div class="overlay"><h3>This file is blocked</h3><p>Google Drive won’t serve it. It may be private, removed or over its download limit.</p><a class="btn red" href="${Drive.view(v.file_id)}" target="_blank" rel="noopener">Open in Drive</a></div>`
      : `<iframe src="${Drive.preview(v.file_id)}" title="${esc(v.title)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    if (box.querySelector('iframe')) box.insertAdjacentHTML('afterend', `<p class="meta">Playing in Google Drive’s player, so subtitles are off. ${esc(why)} <button type="button" class="btn">Try again</button> <a href="${Drive.stream(v.file_id)}" target="_blank" rel="noopener">See Google’s error</a></p>`);
    const retry = box.nextElementSibling?.querySelector('button');
    if (retry) retry.onclick = () => location.reload();
  };
  seek.oninput = () => { if (vid.duration) vid.currentTime = seek.value / 1000 * vid.duration; };
  q('.vol').oninput = e => { vid.volume = e.target.value; vid.muted = false; };
  menu.oninput = e => {
    const { s } = e.target.dataset, val = e.target.value;
    if (s === 'quality') { store.set('quality', val); setQuality(val); }
    else if (s === 'rate') setRate(Number(val));
    else if (s) { look[s] = ['color', 'edge', 'font'].includes(s) ? val : Number(val); store.set('subs', look); restyle(); }
  };
  // lock screen and headphone buttons
  const media = navigator.mediaSession, actions = { play: () => vid.play(), pause: () => vid.pause(), seekbackward: () => skip(-10), seekforward: () => skip(10), nexttrack: next ? () => go(next) : null };
  const bind = on => Object.entries(actions).forEach(([k, f]) => { try { media?.setActionHandler(k, on ? f : null); } catch {} });
  if (media) media.metadata = new MediaMetadata({ title: v.title, artist: label(v) || 'JINE', artwork: [{ src: Drive.thumb(v.file_id, 512) }] });
  bind(true);

  // Subtitles live in the video's database row; list queries leave them out to stay small.
  (async () => {
    const button = q('[data-a=cc]');
    const text = v.subtitles !== undefined ? v.subtitles
      : (await db.from('videos').select('subtitles').eq('id', v.id).maybeSingle()).data?.subtitles;
    if (!text || dead) return;
    cues = parseVtt(text).map((c, n) => ({ ...c, n }));
    if (!cues.length) return;
    subKey = hash(text);
    const saved = v.id && store.get('sync:' + v.id);
    if (saved?.key === subKey) sync = saved;
    showSync();
    applyCC();
    button.hidden = false;
    q('.subset').hidden = false;
  })();

  return {
    cancel,
    // the subtitles with the sync applied, or null when nothing was changed
    retimed: () => cues.length && (sync.shift || sync.rate !== 1) ? build(cues.map(c => [toVideo(c.start), toVideo(c.end), c.text, c.top]).filter(c => c[1] > 0)) : null,
    key(e) {
      const k = e.key.toLowerCase();
      const act = { ' ': toggle, k: toggle, f: full, m: mute, j: () => skip(-10), l: () => skip(10), arrowleft: () => skip(-5), arrowright: () => skip(5),
        arrowup: () => volume(.1), arrowdown: () => volume(-.1), c: () => cues.length && cc(), g: () => nudge(-0.1), h: () => nudge(0.1), p: pip, t: theater, n: () => next && go(next), '>': () => stepRate(1), '<': () => stepRate(-1), escape: () => showMenu(false) }[k]
        || (/^\d$/.test(k) && (() => { vid.currentTime = vid.duration * k / 10 || 0; }));
      // up and down keep scrolling the page unless the player has focus
      if ((k === 'arrowup' || k === 'arrowdown') && !box.contains(document.activeElement)) return;
      if (!act || !vid.isConnected) return;
      if (k === ' ' && e.target.closest('button,a,input[type=checkbox]')) return;
      if (k.startsWith('arrow') && e.target.type === 'range') return;
      e.preventDefault(); act(); wake();
    },
    destroy() {
      dead = true;
      drop();
      cancelAnimationFrame(frame); clearTimeout(idleTimer); clearTimeout(noteTimer); cancel(); bind(false);
      if (v.id && vid.currentTime > 5) store.set('pos:' + v.id, vid.currentTime);
      vid.onerror = null; vid.pause(); vid.removeAttribute('src'); vid.load();
      if (subUrl) URL.revokeObjectURL(subUrl);
    }
  };
}
