const db = supabase.createClient(JINE.SUPABASE_URL, JINE.SUPABASE_KEY);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const label = v => [v.season != null && `Season ${v.season}`, v.episode != null && `Episode ${v.episode}`].filter(Boolean).join(', ');

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem('jine:' + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('jine:' + key, JSON.stringify(value)); } catch {} }
};

const Drive = {
  id(text) {
    const s = String(text).trim();
    return (s.match(/(?:\/d\/|[?&]id=)([\w-]{10,})/) || s.match(/^([\w-]{20,})$/))?.[1] ?? null;
  },
  stream: id => `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${JINE.GOOGLE_API_KEY}`,
  download: id => `https://drive.usercontent.google.com/download?id=${id}&export=download`,
  thumb: (id, width = 640) => `https://drive.google.com/thumbnail?id=${id}&sz=w${width}`,
  backup: id => `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
  preview: id => `https://drive.google.com/file/d/${id}/preview`,
  view: id => `https://drive.google.com/file/d/${id}/view`
};
// self-check for the link parser (shows in the browser console only if it breaks)
console.assert(['/file/d/abcdefghij_1234567890/view', '/open?id=abcdefghij_1234567890', '/uc?export=download&id=abcdefghij_1234567890']
  .every(p => Drive.id('https://drive.google.com' + p) === 'abcdefghij_1234567890') && Drive.id('https://example.com') === null, 'Drive.id is broken');

// original five-leaf clover: one heart-shaped leaf, rotated five times
const CLOVER = `<svg viewBox="-50 -50 100 100" aria-hidden="true">${[0, 72, 144, 216, 288].map(a =>
  `<path transform="rotate(${a})" d="M0-3C-8-13-25-24-18-39Q-10-48 0-37Q10-48 18-39C25-24 8-13 0-3Z"/>`).join('')}<circle r="5"/></svg>`;
document.querySelectorAll('.clover').forEach(el => el.innerHTML = CLOVER);

// Any text subtitle format becomes WebVTT, which is what the player and the database use.
const stamp = sec => new Date(Math.max(0, sec) * 1000).toISOString().slice(11, 23);
const secs = t => t.replace(',', '.').split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
const clean = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const strip = html => html.replace(/\s*\n\s*/g, ' ').replace(/<(\w+:)?br\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ');
// cues are [start, end, text, onTop]; the Set drops the layered duplicates that styled .ass files have
const build = cues => 'WEBVTT\n\n' + [...new Set(cues.filter(c => c[1] > c[0] && c[2].trim()).sort((x, y) => x[0] - y[0])
  .map(([from, to, text, top]) => `${stamp(from)} --> ${stamp(to)}${top ? ' line:0' : ''}\n${text.trim().replace(/\n\s*\n/g, '\n')}`))].join('\n\n');

// .ass and .ssa: keeps timing, italics, bold and top placement. Fonts, colours and animation are dropped.
function fromAss(t) {
  const cols = {}, top = {}, cues = [];
  let section = '';
  for (const line of t.split('\n')) {
    if (line.startsWith('[')) { section = line.trim().toLowerCase(); continue; }
    const [, kind, rest] = line.match(/^(Format|Style|Dialogue):\s*(.*)$/) || [];
    if (!kind) continue;
    if (kind === 'Format') { cols[section] = rest.split(',').map(x => x.trim()); continue; }
    const names = cols[section];
    if (!names) continue;
    const parts = rest.split(',');
    const row = Object.fromEntries(names.map((n, i) => [n, i === names.length - 1 ? parts.slice(i).join(',') : parts[i]]));
    if (kind === 'Style') { top[row.Name] = section.includes('v4+') ? row.Alignment >= 7 : [5, 6, 7].includes(Number(row.Alignment)); continue; }
    if (/\\p[1-9]/.test(row.Text)) continue; // vector drawings, not words
    const an = row.Text.match(/\\an(\d)/);
    const text = clean(row.Text)
      .replace(/\{[^}]*\}/g, tags => [...tags.matchAll(/\\([ib])([01])(?!\d)/g)].map(([, tag, on]) => on === '1' ? `<${tag}>` : `</${tag}>`).join(''))
      .replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ');
    cues.push([secs(row.Start), secs(row.End), text, an ? an[1] >= 7 : top[row.Style]]);
  }
  return build(cues);
}

function toVtt(input) {
  const t = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (t.startsWith('WEBVTT')) return t;
  if (/^\s*\[(script info|events|v4\+? styles)\]/im.test(t)) return fromAss(t);
  if (/<sami/i.test(t)) {
    const syncs = [...t.matchAll(/<sync\s+start\s*=\s*"?(\d+)[^>]*>([\s\S]*?)(?=<sync|<\/body|$)/gi)];
    return build(syncs.map((m, i) => [m[1] / 1000, (syncs[i + 1]?.[1] ?? Number(m[1]) + 4000) / 1000, strip(m[2])]));
  }
  if (/<(\w+:)?tt[\s>]/i.test(t)) return build([...t.matchAll(/<(?:\w+:)?p\s([^>]*)>([\s\S]*?)<\/(?:\w+:)?p>/gi)].map(([, attrs, body]) => {
    const at = name => { const value = attrs.match(new RegExp(`\\b${name}="([\\d:.]+)s?"`))?.[1]; return value ? secs(value) : NaN; };
    return [at('begin'), at('end'), strip(body)];
  }));
  if (/^\{\d+\}\{\d+\}/.test(t)) { // MicroDVD counts frames, and may state its frame rate in the first line
    let fps = 23.976;
    return build([...t.matchAll(/^\{(\d+)\}\{(\d+)\}(.*)$/gm)].flatMap(([, from, to, text]) => {
      if (from <= 1 && to <= 1 && Number(text)) { fps = Number(text); return []; }
      return [[from / fps, to / fps, clean(text.replace(/\{[^}]*\}/g, '')).replace(/\|/g, '\n')]];
    }));
  }
  // SRT, SBV and SubViewer. {\an8}-style tags would show as text.
  const srt = t.replace(/\{\\[^}]*\}/g, '').replace(/\[br\]/gi, '\n')
    .replace(/^(\d+:\d\d:\d\d\.\d+),(\d+:\d\d:\d\d\.\d+)$/gm, '$1 --> $2');
  // pad times such as 0:00:01,5 so the browser doesn't silently drop the line
  return 'WEBVTT\n\n' + srt.replace(/^.*-->.*$/gm, line => line.replace(/(\d+):(\d\d):(\d\d)[,.](\d{1,3})/g,
    (_, h, m, s, ms) => `${h.padStart(2, '0')}:${m}:${s}.${ms.padEnd(3, '0')}`));
}
console.assert(toVtt('1\r\n00:00:01,000 --> 00:00:02,500\r\n{\\an8}Hi, you') === 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHi, you', 'toVtt is broken');
console.assert(toVtt('0:00:01,5 --> 0:00:02,000').endsWith('00:00:01.500 --> 00:00:02.000'), 'toVtt padding is broken');
console.assert(toVtt('[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\an8\\i1}Hi{\\i0}, you\\Nthere')
  === 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500 line:0\n<i>Hi</i>, you\nthere', 'ASS conversion is broken');
const FIELDS = 'id,file_id,title,season,episode,description,created_at,file_720,file_480,intro_at';
// "1:05" or "65" to 65
const toSeconds = t => t.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
console.assert(toSeconds('1:05') === 65 && toSeconds('65') === 65, 'toSeconds is broken');

// "clover ep 5", "s2e3" and "season 2 episode 3" all work, and a bare number also matches the episode
const found = (v, query) => {
  let rest = query.trim().toLowerCase(), season, episode;
  rest = rest.replace(/(^|\s)(?:season|s)\s*(\d+)/, (_, gap, n) => { season = Number(n); return gap; });
  rest = rest.replace(/(^|\s)(?:episode|ep|e)\.?\s*(\d+)/, (_, gap, n) => { episode = Number(n); return gap; });
  const title = v.title.toLowerCase();
  return (season === undefined || v.season === season) && (episode === undefined || v.episode === episode)
    && rest.split(/\s+/).every(w => title.includes(w) || (/^\d+$/.test(w) && v.episode === Number(w)));
};
console.assert(['', 'clover', 'ep 5', 'Episode 5', 's2e5', 'season 2', 'clover 5'].every(q => found({ title: 'Black Clover', season: 2, episode: 5 }, q))
  && !found({ title: 'Black Clover', season: 2, episode: 15 }, 'ep 5'), 'found is broken');
