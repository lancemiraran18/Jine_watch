const login = $('#login'), panel = $('#panel'), form = $('#pub'), save = $('#save'), out = $('#out');
const msg = text => { $('#msg').textContent = text; };
let rows = [], editing = null, player;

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

function values() {
  const f = Object.fromEntries(new FormData(form));
  const file_id = Drive.id(f.link), title = f.title.trim();
  if (!file_id || !title) { msg(file_id ? 'Add a title.' : 'That isn’t a Google Drive file link.'); return null; }
  const subtitle = f.subtitle.trim(), subtitle_id = subtitle ? Drive.id(subtitle) : null;
  if (subtitle && !subtitle_id) { msg('The subtitle link isn’t a Google Drive file link.'); return null; }
  const num = x => x === '' ? null : Number(x);
  return { file_id, subtitle_id, title, season: num(f.season), episode: num(f.episode), description: f.description.trim() };
}
function clearPreview() {
  player?.destroy(); player = null;
  $('#preview').innerHTML = '';
  save.disabled = true;
}
$('#prev').onclick = () => {
  if (!form.reportValidity()) return;
  const v = values();
  if (!v) return;
  clearPreview(); msg('');
  $('#preview').innerHTML = `<div class="player"></div><h3>${esc(v.title)}</h3><p class="meta">${label(v)}</p><p class="desc">${esc(v.description)}</p>`;
  player = mountPlayer($('#preview .player'), v);
  save.disabled = false;
};
form.oninput = e => { if (!e.target.closest('#preview')) save.disabled = true; };
form.onreset = () => {
  editing = null;
  save.textContent = 'Publish';
  $('#formTitle').textContent = 'Publish a video';
  clearPreview();
};
form.onsubmit = async e => {
  e.preventDefault();
  const v = values();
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
  const { data, error } = await db.from('videos').select('*').order('created_at', { ascending: false });
  if (error) { box.innerHTML = ''; return msg(error.message); }
  rows = data;
  box.innerHTML = rows.map(v => `<div class="row item"><span><b>${esc(v.title)}</b> <span class="meta">${label(v)}</span></span><button class="btn" data-edit="${v.id}">Edit</button><button class="btn" data-del="${v.id}">Delete</button></div>`).join('')
    || '<p>Nothing published yet. Paste a Drive link above to start.</p>';
}
$('#list').onclick = async e => {
  const { edit, del } = e.target.dataset;
  if (edit) {
    const v = rows.find(x => x.id === edit);
    form.reset();
    editing = edit;
    form.elements.link.value = Drive.view(v.file_id);
    if (v.subtitle_id) form.elements.subtitle.value = Drive.view(v.subtitle_id);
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
