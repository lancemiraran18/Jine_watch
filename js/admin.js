const login = $('#login'), panel = $('#panel'), form = $('#pub'), save = $('#save'), out = $('#out'), find = $('#find');
const subFile = form.elements.subfile, SUB_HINT = $('#subInfo').textContent;
let rows = [], captioned = new Set(), editing = null, kept = null, picked = null, ready = false, player, msgTimer;

const msg = text => {
  clearTimeout(msgTimer);
  $('#msg').textContent = text;
  msgTimer = setTimeout(() => { $('#msg').textContent = ''; }, 8000);
};

db.auth.onAuthStateChange((_, session) => {
  login.hidden = !!session;
  panel.hidden = out.hidden = !session;
  if (session) setTimeout(list); // Supabase calls made directly in this callback can deadlock
});
login.onsubmit = async e => {
  e.preventDefault();
  msg('Signing in…');
  const { error } = await db.auth.signInWithPassword(Object.fromEntries(new FormData(login)));
  msg(error ? error.message : '');
};
out.onclick = () => db.auth.signOut();

// subtitle files often aren't UTF-8
function decode(bytes) {
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes);
  const text = new TextDecoder().decode(bytes);
  return text.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : text;
}
const countLines = vtt => vtt.split('-->').length - 1;
const subInfo = text => { $('#subInfo').textContent = text; };
subFile.onchange = async () => {
  picked = null;
  const file = subFile.files[0];
  if (!file) return subInfo(SUB_HINT);
  const vtt = toVtt(decode(new Uint8Array(await file.arrayBuffer())));
  if (!countLines(vtt)) {
    subFile.value = '';
    return subInfo(`Couldn’t read ${file.name}. Use a text subtitle file such as .ass or .srt. Picture subtitles (.sup, .idx) don’t work.`);
  }
  picked = vtt;
  subInfo(`${file.name}: ${countLines(vtt)} lines ready`);
};

const linkImg = $('#linkInfo img'), linkText = $('#linkInfo span');
function showLink() {
  const value = form.elements.link.value.trim(), id = Drive.id(value);
  $('#linkInfo').hidden = !value;
  linkImg.hidden = !id;
  if (id) linkImg.src = Drive.thumb(id, 320);
  linkText.textContent = id ? (ytId(id) ? 'YouTube video found. Set it to Public or Unlisted.' : 'Drive file found. Share it as “Anyone with the link”.') : 'This isn’t a Drive or YouTube link yet.';
}
linkImg.onerror = () => { linkImg.hidden = true; linkText.textContent = 'No thumbnail. Check that the file is shared as “Anyone with the link”.'; };
form.elements.link.oninput = showLink;

function values() {
  const f = Object.fromEntries(new FormData(form));
  const file_id = Drive.id(f.link), title = f.title.trim();
  if (!file_id || !title) { msg(file_id ? 'Add a title.' : 'That isn’t a Google Drive or YouTube link.'); return null; }
  const alt = {};
  for (const q of ['720', '480']) {
    const link = f['link' + q].trim();
    alt['file_' + q] = link ? Drive.id(link) : null;
    if (link && (!alt['file_' + q] || ytId(alt['file_' + q]))) { msg(`The ${q}p link isn’t a Google Drive file link.`); return null; }
  }
  const intro = f.intro.trim();
  if (intro && !/^(\d+:)?\d+$/.test(intro)) { msg('Write the intro start as m:ss, for example 1:05.'); return null; }
  const num = x => x === '' ? null : Number(x);
  const subtitles = picked ?? (form.elements.nosubs.checked ? null : kept);
  return { ...alt, intro_at: intro ? toSeconds(intro) : null, file_id, subtitles, title, episode_title: f.episode_title.trim(), season: num(f.season), episode: num(f.episode), description: f.description.trim() };
}

// one button: Preview first, then Publish
function setReady(on) {
  ready = on;
  save.textContent = on ? (editing ? 'Save changes' : 'Publish') : 'Preview';
}
function clearPreview() {
  player?.destroy(); player = null;
  $('#preview').innerHTML = '';
  setReady(false);
}
function preview(v) {
  clearPreview();
  msg('');
  $('#preview').innerHTML = `<div class="player"></div><p class="meta">${esc(v.title)}${label(v) && `, ${esc(label(v))}`}. ${v.subtitles ? `${countLines(v.subtitles)} subtitle lines.` : 'No subtitles.'} Check that it plays. ${ytId(v.file_id) ? 'YouTube uses its own captions and quality. ' : ''}If subtitles are early or late, sync them in the player’s settings, then publish.</p>`;
  const yt = ytId(v.file_id);
  if (yt) $('#preview .player').innerHTML = `<iframe src="https://www.youtube.com/embed/${yt}" title="Preview" allowfullscreen></iframe>`;
  else player = mountPlayer($('#preview .player'), v);
  setReady(true);
}
form.oninput = e => { if (ready && !e.target.closest('#preview')) setReady(false); };
form.onreset = () => {
  editing = kept = picked = null;
  $('#nosubsBox').hidden = $('#linkInfo').hidden = true;
  $('#extras').open = false;
  $('#formTitle').textContent = 'Add a video';
  $('#clear').textContent = 'Clear';
  subInfo(SUB_HINT);
  clearPreview();
};
form.onsubmit = async e => {
  e.preventDefault();
  const v = values();
  if (!v) return;
  if (!ready) return preview(v);
  const synced = player?.retimed();
  if (synced) v.subtitles = synced; // saved for every viewer
  save.disabled = true;
  const table = db.from('videos');
  const { data, error } = await (editing ? table.update(v).eq('id', editing) : table.insert(v)).select('id');
  save.disabled = false;
  if (error || !data.length) return msg(error?.message || 'Blocked: this account isn’t the admin set in supabase.sql.');
  const next = !editing && v.episode != null ? { title: v.title, season: v.season, episode: v.episode + 1 } : null;
  msg(editing ? 'Saved.' : next ? `Published. The form is ready for episode ${next.episode}.` : 'Published.');
  form.reset();
  for (const k in next) form.elements[k].value = next[k] ?? '';
  list();
};

async function list() {
  if (!rows.length) $('#list').innerHTML = '<div class="skel"></div>';
  const [all, subbed] = await Promise.all([
    db.from('videos').select(FIELDS).order('created_at', { ascending: false }),
    db.from('videos').select('id').not('subtitles', 'is', null)
  ]);
  if (all.error) { $('#list').innerHTML = ''; return msg(all.error.message); }
  rows = all.data;
  captioned = new Set((subbed.data || []).map(v => v.id));
  draw();
}
function draw() {
  $('#count').textContent = rows.length === 1 ? '1 video' : `${rows.length} videos`;
  $('#list').innerHTML = rows.filter(v => found(v, find.value)).map(v => {
    const tags = [captioned.has(v.id) && 'Subtitles', v.file_720 && '720p', v.file_480 && '480p', v.intro_at != null && 'Skip intro'].filter(Boolean);
    return `<article class="item"><img src="${Drive.thumb(v.file_id, 200)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">
      <div><b>${esc(v.title)}</b><span class="meta">${esc(label(v))}</span><span>${tags.map(t => `<i>${t}</i>`).join('')}</span></div>
      <button type="button" class="btn" data-edit="${v.id}">Edit</button><button type="button" class="btn" data-del="${v.id}">Delete</button></article>`;
  }).join('') || `<p>${rows.length ? 'Nothing matches that search.' : 'Nothing published yet. Add your first video with the form.'}</p>`;
}
find.oninput = draw;

$('#list').onclick = async e => {
  const { edit, del } = e.target.dataset;
  if (edit) {
    const { data, error } = await db.from('videos').select('subtitles').eq('id', edit).single();
    if (error) return msg(error.message);
    const v = rows.find(x => x.id === edit);
    form.reset();
    editing = edit;
    kept = data.subtitles;
    $('#nosubsBox').hidden = !kept;
    if (kept) subInfo(`${countLines(kept)} lines saved. Drop a file to replace them.`);
    form.elements.link.value = Drive.view(v.file_id);
    for (const q of ['720', '480']) form.elements['link' + q].value = v['file_' + q] ? Drive.view(v['file_' + q]) : '';
    form.elements.intro.value = v.intro_at ?? '';
    for (const k of ['title', 'season', 'episode', 'episode_title', 'description']) form.elements[k].value = v[k] ?? '';
    $('#extras').open = !!(v.file_720 || v.file_480 || v.intro_at != null);
    $('#formTitle').textContent = 'Edit video';
    $('#clear').textContent = 'Cancel edit';
    showLink();
    form.scrollIntoView({ behavior: 'smooth' });
  }
  if (del && confirm('Delete this video from JINE? The file stays in your Drive.')) {
    const { data, error } = await db.from('videos').delete().eq('id', del).select('id');
    msg(error?.message || (data.length ? 'Deleted.' : 'Blocked: not the admin.'));
    if (del === editing) form.reset();
    list();
  }
};
