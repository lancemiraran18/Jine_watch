const login = $('#login'), panel = $('#panel'), form = $('#pub'), save = $('#save'), out = $('#out');
const msg = text => { $('#msg').textContent = text; };
let rows = [], editing = null, kept = null, player;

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

// SRT files often aren't UTF-8
function decode(bytes) {
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
  const text = new TextDecoder().decode(bytes);
  return text.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : text;
}
async function values() {
  const f = Object.fromEntries(new FormData(form));
  const file_id = Drive.id(f.link), title = f.title.trim();
  if (!file_id || !title) { msg(file_id ? 'Add a title.' : 'That isn’t a Google Drive file link.'); return null; }
  const sub = form.elements.subfile.files[0];
  let subtitles = form.elements.nosubs.checked ? null : kept;
  if (sub) {
    subtitles = toVtt(decode(new Uint8Array(await sub.arrayBuffer())));
    if (!subtitles.includes('-->')) { msg('That subtitle file has no timed lines. Use .srt or .vtt.'); return null; }
  }
  const alt = {};
  for (const q of ['720', '480']) {
    const link = f['link' + q].trim();
    alt['file_' + q] = link ? Drive.id(link) : null;
    if (link && !alt['file_' + q]) { msg(`The ${q}p link isn’t a Google Drive file link.`); return null; }
  }
  const intro = f.intro.trim();
  if (intro && !/^(\d+:)?\d+$/.test(intro)) { msg('Write the intro start as m:ss, for example 1:05.'); return null; }
  const intro_at = intro ? toSeconds(intro) : null;
  const num = x => x === '' ? null : Number(x);
  return { ...alt, intro_at, file_id, subtitles, title, season: num(f.season), episode: num(f.episode), description: f.description.trim() };
}
function clearPreview() {
  player?.destroy(); player = null;
  $('#preview').innerHTML = '';
  save.disabled = true;
}
$('#prev').onclick = async () => {
  if (!form.reportValidity()) return;
  const v = await values();
  if (!v) return;
  clearPreview(); msg('');
  $('#preview').innerHTML = `<div class="player"></div><h3>${esc(v.title)}</h3><p class="meta">${label(v)}</p><p class="meta">${v.subtitles ? `Subtitle lines: ${v.subtitles.split('-->').length - 1}` : 'No subtitles'}</p><p class="desc">${esc(v.description)}</p>`;
  player = mountPlayer($('#preview .player'), v);
  save.disabled = false;
};
form.oninput = e => { if (!e.target.closest('#preview')) save.disabled = true; };
form.onreset = () => {
  editing = null;
  kept = null;
  $('#nosubsBox').hidden = true;
  save.textContent = 'Publish';
  $('#formTitle').textContent = 'Publish a video';
  clearPreview();
};
form.onsubmit = async e => {
  e.preventDefault();
  const v = await values();
  if (!v) return;
  save.disabled = true;
  const table = db.from('videos');
  const { data, error } = await (editing ? table.update(v).eq('id', editing) : table.insert(v)).select();
  if (error || !data.length) { save.disabled = false; return msg(error?.message || 'Blocked: this account isn’t the admin set in supabase.sql.'); }
  msg(editing ? 'Saved.' : 'Published.');
  form.reset();
  list();
};

async function list() {
  const box = $('#list');
  if (!rows.length) box.innerHTML = '<div class="skel"></div>';
  const { data, error } = await db.from('videos').select(FIELDS).order('created_at', { ascending: false });
  if (error) { box.innerHTML = ''; return msg(error.message); }
  rows = data;
  box.innerHTML = rows.map(v => `<div class="row item"><span><b>${esc(v.title)}</b> <span class="meta">${label(v)}</span></span><button class="btn" data-edit="${v.id}">Edit</button><button class="btn" data-del="${v.id}">Delete</button></div>`).join('')
    || '<p>Nothing published yet. Paste a Drive link above to start.</p>';
}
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
    form.elements.link.value = Drive.view(v.file_id);
    for (const q of ['720', '480']) form.elements['link' + q].value = v['file_' + q] ? Drive.view(v['file_' + q]) : '';
    form.elements.intro.value = v.intro_at ?? '';
    for (const k of ['title', 'season', 'episode', 'description']) form.elements[k].value = v[k] ?? '';
    save.textContent = 'Save changes';
    $('#formTitle').textContent = 'Edit video';
    msg('Preview your changes, then save.');
    scrollTo(0, 0);
  }
  if (del && confirm('Delete this video from JINE? The file stays in your Drive.')) {
    const { data, error } = await db.from('videos').delete().eq('id', del).select();
    msg(error?.message || (data.length ? 'Deleted.' : 'Blocked: not the admin.'));
    if (del === editing) form.reset();
    list();
  }
};
