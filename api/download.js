// archive.org sends no Content-Disposition or CORS header, so the browser cannot force a save by itself.
// shortcut: uses Vercel bandwidth and stops at the function time limit (300 s); use a host that sends attachment headers if files outgrow that.
export async function GET(request) {
  const file = new URL(request.url).searchParams.get('file') || '';
  // archive.org video files only, and no hotlinking from other sites
  if (request.headers.get('sec-fetch-site') === 'cross-site' || !/^[\w.-]+\/[^?#\s\\]+\.(mp4|m4v|webm)$/i.test(file))
    return new Response('Not allowed', { status: 400 });
  const res = await fetch('https://archive.org/download/' + file);
  if (!res.ok) return new Response('archive.org could not send this file', { status: 502 });
  const name = file.split('/').pop().replace(/%[0-9a-f]{2}/gi, '_').replace(/[^\w.-]/g, '_');
  const headers = { 'Content-Type': res.headers.get('content-type') || 'video/mp4', 'Content-Disposition': `attachment; filename="${name}"` };
  const size = res.headers.get('content-length');
  if (size) headers['Content-Length'] = size;
  return new Response(res.body, { headers });
}
