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

// SRT differs from VTT in the header and the decimal mark; {\an8}-style tags would show as text
const toVtt = text => {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\{\\[^}]*\}/g, '');
  if (t.startsWith('WEBVTT')) return t;
  // pad times such as 0:00:01,5 so the browser doesn't silently drop the line
  return 'WEBVTT\n\n' + t.replace(/^.*-->.*$/gm, line => line.replace(/(\d+):(\d\d):(\d\d)[,.](\d{1,3})/g,
    (_, h, m, s, ms) => `${h.padStart(2, '0')}:${m}:${s}.${ms.padEnd(3, '0')}`));
};
console.assert(toVtt('1\r\n00:00:01,000 --> 00:00:02,500\r\n{\\an8}Hi, you') === 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHi, you', 'toVtt is broken');
console.assert(toVtt('0:00:01,5 --> 0:00:02,000').endsWith('00:00:01.500 --> 00:00:02.000'), 'toVtt padding is broken');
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
