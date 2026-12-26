// One line-icon set, 24px grid
const ICONS = {
  play: 'M6 4l14 8-14 8z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  next: 'M5 4l10 8-10 8zM19 5v14',
  sound: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
  muted: 'M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6',
  cc: 'M3 5h18v14H3zM7 11h3M13 11h4M7 15h5M15 15h2',
  full: 'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5'
};
const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// Custom player. Returns { key, cancel, destroy }.
function mountPlayer(box, v, { next, go, autostart } = {}) {
  let idleTimer, countTimer, wasIdle, saved = 0, dead = false, subs, subUrl;
  box.classList.add('loading');
  box.innerHTML = `
    <video playsinline preload="metadata" poster="${Drive.thumb(v.file_id, 1280)}" src="${Drive.stream(v.file_id)}"></video>
    <div class="controls">
      <input class="seek" type="range" min="0" max="1000" value="0" aria-label="Seek">
      <div class="bar">
        <button type="button" data-a="play" aria-label="Play or pause">${icon('play')}</button>
        ${next ? `<button type="button" data-a="next" aria-label="Next video">${icon('next')}</button>` : ''}
        <span class="time">0:00 / 0:00</span>
        <button type="button" data-a="mute" aria-label="Mute">${icon('sound')}</button>
        <input class="vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">
        <button type="button" data-a="cc" aria-label="Subtitles" aria-pressed="true" hidden>${icon('cc')}</button>
        <select aria-label="Playback speed">${[0.5, 0.75, 1, 1.25, 1.5, 2].map(r => `<option value="${r}" ${r === 1 ? 'selected' : ''}>${r}x</option>`).join('')}</select>
        <button type="button" data-a="full" aria-label="Fullscreen">${icon('full')}</button>
      </div>
    </div>
    <div class="overlay" hidden></div>`;
  const q = s => box.querySelector(s);
  const vid = q('video'), seek = q('.seek'), over = q('.overlay');

  const fmt = t => {
    t = Math.floor(t || 0);
    const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0');
  };
  const wake = () => {
    box.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!vid.paused && !q('.controls :focus-visible')) box.classList.add('idle'); }, 2500);
  };
  const cancel = () => { clearInterval(countTimer); over.hidden = true; };
  const toggle = () => vid.paused ? vid.play().catch(() => {}) : vid.pause();
  const skip = d => { vid.currentTime = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + d)); };
  const mute = () => { vid.muted = !vid.muted; };
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen();
    else vid.webkitEnterFullscreen?.(); // iPhone
  };

  const cc = () => {
    const on = subs.mode !== 'showing';
    subs.mode = on ? 'showing' : 'hidden';
    q('[data-a=cc]').setAttribute('aria-pressed', on);
  };

  box.onpointerdown = () => { wasIdle = box.classList.contains('idle'); wake(); };
  box.onpointermove = box.onfocusin = wake;
  box.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a) ({ play: toggle, mute, full, cc, next: () => go(next) })[a]();
    else if (e.target === vid && !wasIdle) toggle(); // first tap on hidden controls only reveals them
  };
  vid.onplay = vid.onpause = () => {
    q('[data-a=play]').innerHTML = icon(vid.paused ? 'play' : 'pause');
    if (!vid.paused) cancel();
    wake();
  };
  vid.onvolumechange = () => { q('[data-a=mute]').innerHTML = icon(vid.muted || !vid.volume ? 'muted' : 'sound'); };
  vid.ontimeupdate = () => {
    seek.value = vid.currentTime / vid.duration * 1000 || 0;
    q('.time').textContent = `${fmt(vid.currentTime)} / ${fmt(vid.duration)}`;
    if (v.id && Math.abs(vid.currentTime - saved) > 3) store.set('pos:' + v.id, saved = vid.currentTime);
  };
  vid.onloadedmetadata = () => {
    box.classList.remove('loading');
    const at = store.get('pos:' + v.id, 0);
    if (at > 5 && at < vid.duration - 10) vid.currentTime = at;
    vid.ontimeupdate();
    if (autostart) vid.play().catch(() => {});
  };
  vid.onended = () => {
    if (v.id) store.set('pos:' + v.id, 0);
    if (!next || !store.get('autoplay', false)) return;
    let n = 5;
    over.hidden = false;
    over.innerHTML = `<h3>Next: ${esc(next.title)}</h3><p>${label(next)}</p><p>Playing in <b>${n}</b></p><button type="button" class="btn">Cancel</button>`;
    over.querySelector('button').onclick = cancel;
    countTimer = setInterval(() => {
      if (--n) over.querySelector('b').textContent = n;
      else { cancel(); go(next); }
    }, 1000);
  };
  // Direct stream failed: blocked file gets a message, anything else gets Drive's preview player.
  vid.onerror = async () => {
    let reason = '', why = 'This browser can’t play the file. Use MP4 with H.264 video and AAC audio.';
    try {
      const r = await fetch(Drive.stream(v.file_id), { headers: { Range: 'bytes=0-1' } });
      if (!r.ok) { const { error } = await r.json(); reason = error?.errors?.[0]?.reason || ''; why = `Google says: ${error?.message}`; }
      else r.body?.cancel();
    } catch { why = 'The Drive API request failed.'; }
    if (dead) return;
    box.classList.remove('loading', 'idle');
    box.innerHTML = /notFound|downloadQuotaExceeded|cannotDownload|fileNotDownloadable/.test(reason)
      ? `<div class="overlay"><h3>This file is blocked</h3><p>Google Drive won’t serve it. It may be private, removed or over its download limit.</p><a class="btn red" href="${Drive.view(v.file_id)}" target="_blank" rel="noopener">Open in Drive</a></div>`
      : `<iframe src="${Drive.preview(v.file_id)}" title="${esc(v.title)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    if (box.querySelector('iframe')) box.insertAdjacentHTML('afterend', `<p class="meta">Playing in Google Drive’s player, so subtitles are off. ${esc(why)}</p>`);
  };
  seek.oninput = () => { if (vid.duration) vid.currentTime = seek.value / 1000 * vid.duration; };
  q('.vol').oninput = e => { vid.volume = e.target.value; vid.muted = false; };
  q('select').onchange = e => { vid.playbackRate = e.target.value; };

  // Subtitles live in the video's database row; list queries leave them out to stay small.
  (async () => {
    const button = q('[data-a=cc]');
    const text = v.subtitles !== undefined ? v.subtitles
      : (await db.from('videos').select('subtitles').eq('id', v.id).maybeSingle()).data?.subtitles;
    if (!text || dead) return;
    const track = document.createElement('track');
    Object.assign(track, { kind: 'subtitles', label: 'Subtitles', srclang: 'en', default: true });
    track.src = subUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
    vid.append(track);
    subs = track.track;
    subs.mode = 'showing';
    button.hidden = false;
  })();

  return {
    cancel,
    key(e) {
      const k = e.key.toLowerCase();
      const act = { ' ': toggle, f: full, m: mute, arrowleft: () => skip(-5), arrowright: () => skip(5) }[k];
      if (!act || !vid.isConnected) return;
      if (k === ' ' && e.target.closest('button,a,input[type=checkbox]')) return;
      if (k.startsWith('arrow') && e.target.type === 'range') return;
      e.preventDefault(); act(); wake();
    },
    destroy() {
      dead = true;
      clearTimeout(idleTimer); cancel();
      if (v.id && vid.currentTime > 5) store.set('pos:' + v.id, vid.currentTime);
      vid.onerror = null; vid.pause(); vid.removeAttribute('src'); vid.load();
      if (subUrl) URL.revokeObjectURL(subUrl);
    }
  };
}
