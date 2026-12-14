/* POST /api/upload  (multipart form fields "file" + optional "dest",
                      or JSON { filename, contentType, dataBase64, dest })
   Requires a valid session. Validates the image type (declared + magic bytes) and
   size, then commits it with a safe unique name into one of a FIXED set of folders.
   Returns { src }.

   Videos (dest "video"): an MP4, WebM or MOV up to 20 MB goes to uploads/videos/. 20 MB because
   Cloudflare Pages will not serve a single file over 25 MiB, and the Worker holds the file plus its
   base64 copy in memory to commit it. Longer videos belong on YouTube/Facebook/Instagram, pasted as
   a link — the site manager says so when a file is too big.

   Documents (dest "docs"): a PDF up to 10 MB goes to uploads/docs/ (js/render.js safePdf).

   The destination is never a caller-supplied path: "dest" is a short name that is
   looked up in DESTS, and anything not in that table is rejected. A caller can
   therefore not write outside these folders, and cannot traverse out of them —
   the filename is rebuilt from a slug plus random hex, never from user input. */
import { json, requireSession, ghPutFile, bytesToBase64, missingEnv } from './_lib.js';

const MAX_BYTES = 20 * 1024 * 1024;      // a backstop: the site manager shrinks photos to 5 MB / 2400 px before sending
const MAX_PDF_BYTES = 10 * 1024 * 1024;  // PDF flyers, agendas and forms for events/announcements
const EXT_FOR = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const VIDEO_EXT_FOR = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
const PDF_EXT_FOR = { 'application/pdf': 'pdf' };

/* name the client may ask for -> the only folders this endpoint can ever write to */
const DESTS = {
  gallery: 'uploads/gallery/',  // Gallery-page photos (content/gallery.json)
  site: 'uploads/site/',        // photos placed on Home / About / Events (js/render.js safeSrc)
  video: 'uploads/videos/',     // short video files for the gallery (js/render.js safeVideoSrc)
  docs: 'uploads/docs/',        // PDF flyers and handouts for events/announcements (js/render.js safePdf)
};

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405, { 'Allow': 'POST' });

  const session = await requireSession(context);
  if (!session) return json({ ok: false, error: 'Your session has ended. Please sign in again.' }, 401);

  const miss = missingEnv(env, ['GITHUB_TOKEN']);
  if (miss.length) return json({ ok: false, error: 'Uploads aren’t set up yet. Please contact your web person.' }, 500);

  let bytes, contentType, originalName, dest;
  const ctype = request.headers.get('content-type') || '';
  try {
    if (ctype.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') return json({ ok: false, error: 'Please choose a photo to add.' }, 400);
      contentType = file.type;
      originalName = file.name || 'photo';
      dest = form.get('dest');
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const b = await request.json();
      contentType = (b && b.contentType) || '';
      originalName = (b && b.filename) || 'photo';
      dest = b && b.dest;
      const raw = String((b && b.dataBase64) || '').split(',').pop();
      const bin = atob(raw);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    }
  } catch {
    return json({ ok: false, error: 'We couldn’t read that photo. Please try another file.' }, 400);
  }

  const dir = DESTS[typeof dest === 'string' && dest ? dest : 'gallery'];
  if (!dir) return json({ ok: false, error: 'We don’t know where that photo should go.' }, 400);

  const isVideo = dest === 'video';
  const isPdf = dest === 'docs';
  const ext = isVideo ? VIDEO_EXT_FOR[contentType] : isPdf ? PDF_EXT_FOR[contentType] : EXT_FOR[contentType];
  const thing = isVideo ? 'video' : isPdf ? 'PDF' : 'photo';
  if (!ext) {
    return json({ ok: false, error: isVideo
      ? 'Videos need to be an MP4, MOV or WebM file.'
      : isPdf
        ? 'Documents need to be a PDF file.'
        : 'Photos need to be a JPG, PNG, or WebP image.' }, 400);
  }
  if (!bytes || bytes.length === 0) return json({ ok: false, error: `That ${thing} looks empty.` }, 400);
  const maxBytes = isPdf ? MAX_PDF_BYTES : MAX_BYTES;
  if (bytes.length > maxBytes) {
    return json({ ok: false, error: isVideo
      ? 'That video is too large. Videos uploaded here must be under 20 MB (about 15–30 seconds from a phone). For a longer one, post it on YouTube, Facebook or Instagram and paste the link instead.'
      : isPdf
        ? 'That PDF is too large. Please use one under 10 MB.'
        : 'That photo is too large. Please use one under 20 MB.' }, 400);
  }
  if (!sniff(bytes, ext)) return json({ ok: false, error: `That file doesn’t look like a real ${thing}.` }, 400);

  const base = slugify(String(originalName).replace(/\.[^.]+$/, '')) || (isPdf ? 'document' : thing);
  const filename = `${base}-${randHex(4)}.${ext}`;
  const path = dir + filename;

  const put = await ghPutFile(env, path, bytesToBase64(bytes), `Add ${thing} ${filename} (via site manager)`, null);
  if (!put.ok) return json({ ok: false, error: `The ${thing} didn’t upload. Please try again in a minute.` }, 502);

  return json({ ok: true, src: path });
}

function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}
function randHex(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let hex = '';
  for (let i = 0; i < b.length; i++) hex += b[i].toString(16).padStart(2, '0');
  return hex;
}
function sniff(b, ext) {
  if (ext === 'pdf') return b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;
  if (b.length < 12) return false;
  if (ext === 'jpg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === 'png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  // MP4 and MOV are both ISO media files: 'ftyp' at byte 4. WebM is Matroska: the EBML magic.
  if (ext === 'mp4' || ext === 'mov') return b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
  if (ext === 'webm') return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
  if (ext === 'webp') return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return false;
}
