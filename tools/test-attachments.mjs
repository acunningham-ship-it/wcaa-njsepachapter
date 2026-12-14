/* Tests photo + PDF attachments on Events AND Home Announcements. Run: node tools/test-attachments.mjs
 *
 * Covers:
 *  - functions/api/upload.js: dest "docs" (%PDF- magic bytes, 10 MB cap, folder isolation vs photos & videos)
 *  - js/render.js: safePdf() strict allowlist (uploads/docs/*.pdf, no traversal, no control chars)
 *  - js/validate-content.js: accepts valid photo+PDF, rejects unsafe paths & long pdfLabel on both events & announcements
 *  - js/blocks.js: renders photo + PDF badge/button with XSS escaping & default "View PDF" label, byte-identical when absent
 *  - admin/fields.js: exposes image + pdf + pdfLabel on both announcement and events.items
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { signToken, makeSessionCookie, base64ToBytes } from '../functions/api/_lib.js';
import { onRequest as upload } from '../functions/api/upload.js';
import { safePdf } from '../js/render.js';
import { renderPage } from '../js/blocks.js';
import { validateContent } from '../js/validate-content.js';
import { FIELDS } from '../admin/fields.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = JSON.parse(readFileSync(join(ROOT, 'content/pages.json'), 'utf8'));
const SITE = JSON.parse(readFileSync(join(ROOT, 'content/site.json'), 'utf8'));
const clone = (x) => JSON.parse(JSON.stringify(x));

let pass = 0, fail = 0;
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail).slice(0, 260))); }
};

/* ---------- 1. safePdf allowlist ---------- */
{
  ok('safePdf accepts uploads/docs/*.pdf', safePdf('uploads/docs/spring-flyer-1a2b3c4d.pdf') === 'uploads/docs/spring-flyer-1a2b3c4d.pdf');
  ok('safePdf trims surrounding spaces', safePdf('  uploads/docs/a.pdf  ') === 'uploads/docs/a.pdf');
  for (const bad of [
    '', null, 42, 'uploads/site/flyer.pdf', 'uploads/gallery/flyer.pdf', 'uploads/videos/flyer.pdf',
    'uploads/docs/flyer.html', 'uploads/docs/flyer.svg', 'uploads/docs/flyer.pdf.html',
    'uploads/docs/../site/x.pdf', 'uploads/docs/sub/x.pdf', 'https://evil.example/x.pdf',
    'javascript:alert(1)', 'data:application/pdf;base64,JVBERi0=', 'uploads/docs/a\u0000.pdf',
    'uploads/docs/a\n.pdf', 'uploads/docs/"onclick="x.pdf',
  ]) {
    ok('safePdf rejects ' + JSON.stringify(bad), safePdf(bad) === '');
  }
}

/* ---------- 2. /api/upload dest "docs" ---------- */
{
  const puts = [];
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).startsWith('https://api.github.com/') || init.method !== 'PUT') throw new Error('unexpected fetch ' + url);
    puts.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ commit: { sha: 'pdf123' } }), { status: 201 });
  };
  const SECRET = 'attach-secret-'.repeat(4);
  const ENV = { SESSION_SECRET: SECRET, GITHUB_TOKEN: 'ghp_test', GITHUB_REPO: 'example/repo' };
  const COOKIE = makeSessionCookie(await signToken({ exp: Date.now() + 3600e3, sub: 'Helene' }, SECRET), 3600).split(';')[0];
  const MB = 1024 * 1024;
  const pdfBytes = (size) => {
    const b = new Uint8Array(size);
    b.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]); // %PDF-1.4\n
    return b;
  };
  const pngBytes = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  async function postUpload(bytes, name, type, dest) {
    const form = new FormData();
    form.append('file', new File([bytes], name, { type }));
    if (dest) form.append('dest', dest);
    const res = await upload({ request: new Request('http://localhost/api/upload', { method: 'POST', headers: { cookie: COOKIE }, body: form }), env: ENV });
    return { status: res.status, json: await res.json() };
  }

  const good = pdfBytes(2048);
  let r = await postUpload(good, 'Spring Workshop Flyer!.pdf', 'application/pdf', 'docs');
  ok('valid PDF accepted into uploads/docs/', r.status === 200 && /^uploads\/docs\/spring-workshop-flyer-[0-9a-f]{8}\.pdf$/.test(r.json.src || ''), r);
  const lastPut = puts.at(-1);
  ok('  ...and exact PDF bytes committed', lastPut && base64ToBytes(lastPut.body.content).length === good.length && base64ToBytes(lastPut.body.content)[0] === 0x25);

  r = await postUpload(pdfBytes(10 * MB), 'exact10.pdf', 'application/pdf', 'docs');
  ok('exactly 10 MB PDF is accepted', r.status === 200, r);

  const nBefore = puts.length;
  r = await postUpload(pdfBytes(10 * MB + 1), 'too-big.pdf', 'application/pdf', 'docs');
  ok('PDF over 10 MB is rejected with 10 MB message', r.status === 400 && /under 10 MB/.test(r.json.error || ''), r);

  r = await postUpload(new TextEncoder().encode('<script>alert(1)</script>'), 'fake.pdf', 'application/pdf', 'docs');
  ok('spoofed HTML pretending to be PDF is rejected by magic bytes', r.status === 400 && /real PDF/.test(r.json.error || ''), r);

  r = await postUpload(pngBytes(), 'photo.png', 'image/png', 'docs');
  ok('PNG cannot be uploaded into docs folder', r.status === 400, r);

  r = await postUpload(good, 'flyer.pdf', 'application/pdf', 'site');
  ok('PDF cannot be uploaded into site photo folder', r.status === 400, r);

  r = await postUpload(good, 'flyer.pdf', 'application/pdf', 'gallery');
  ok('PDF cannot be uploaded into gallery photo folder', r.status === 400, r);

  r = await postUpload(good, 'flyer.pdf', 'application/pdf', 'video');
  ok('PDF cannot be uploaded into video folder', r.status === 400, r);

  r = await postUpload(good, 'flyer.pdf', 'application/pdf', '../evil');
  ok('unknown dest is rejected', r.status === 400, r);

  ok('none of the rejected uploads committed anything', puts.length === nBefore, puts.length - nBefore);
}

/* ---------- 3. Events + Announcements validation & rendering ---------- */
{
  const doc = (pages) => ({ pages });
  const baseIndex = clone(CONTENT.pages[0]);
  const baseEvents = clone(CONTENT.pages[2]);
  const baseIndexHtml = renderPage(baseIndex, SITE);
  const baseEventsHtml = renderPage(baseEvents, SITE);

  /* Events: photo + PDF */
  const evPage = clone(baseEvents);
  const ev = evPage.sections[0].blocks[1].items[0];
  ev.image = 'uploads/site/flyer-11223344.jpg';
  ev.pdf = 'uploads/docs/agenda-55667788.pdf';
  ev.pdfLabel = 'Download Event Flyer & Agenda';
  ok('event with photo + PDF validates', validateContent(doc([baseIndex, evPage])).ok === true, validateContent(doc([baseIndex, evPage])));
  const evHtml = renderPage(evPage, SITE);
  ok('event renders photo', evHtml.includes('<div class="wcaa-ev__media"><img src="uploads/site/flyer-11223344.jpg"'));
  ok('event renders PDF button in .wcaa-ev__actions even without registration', evHtml.includes('<div class="wcaa-ev__actions"><a class="wcaa-btn wcaa-btn--outline wcaa-btn--lg wcaa-ev__pdf" href="uploads/docs/agenda-55667788.pdf" target="_blank" rel="noopener noreferrer"><span class="wcaa-ev__pdf-tag" aria-hidden="true">PDF</span> Download Event Flyer &amp; Agenda</a></div>'));

  /* Default PDF label + XSS escaping */
  const evDefault = clone(evPage);
  delete evDefault.sections[0].blocks[1].items[0].pdfLabel;
  ok('event PDF falls back to "View PDF"', renderPage(evDefault, SITE).includes('PDF</span> View PDF</a>'));

  const evXss = clone(evPage);
  evXss.sections[0].blocks[1].items[0].pdfLabel = '<img src=x onerror=alert(1)>';
  const evXssHtml = renderPage(evXss, SITE);
  ok('event pdfLabel is HTML-escaped', evXssHtml.includes('&lt;img src=x onerror=alert(1)&gt;') && !evXssHtml.includes('<img src=x'));

  /* Invalid event PDF / pdfLabel rejected */
  const badEvPdf = clone(evPage);
  badEvPdf.sections[0].blocks[1].items[0].pdf = 'https://evil.example/a.pdf';
  let v = validateContent(doc([baseIndex, badEvPdf]));
  ok('event rejects off-site PDF URL', v.ok === false && /\.pdf$/.test(v.path || ''), v);
  ok('  ...and renderer drops tampered event PDF', !renderPage(badEvPdf, SITE).includes('evil.example'));

  const badEvLabel = clone(evPage);
  badEvLabel.sections[0].blocks[1].items[0].pdfLabel = 'x'.repeat(121);
  v = validateContent(doc([baseIndex, badEvLabel]));
  ok('event rejects pdfLabel > 120 chars', v.ok === false && /\.pdfLabel$/.test(v.path || ''), v);

  /* Announcement: photo + PDF */
  const annPage = clone(baseIndex);
  const ann = annPage.sections[0].blocks[0];
  ann.image = 'uploads/site/board-photo-aabbccdd.jpg';
  ann.pdf = 'uploads/docs/newsletter-99887766.pdf';
  ann.pdfLabel = 'Read Full Notice';
  ok('announcement with photo + PDF validates', validateContent(doc([annPage])).ok === true, validateContent(doc([annPage])));
  const annHtml = renderPage(annPage, SITE);
  ok('announcement renders photo', annHtml.includes('<div class="wcaa-ann__media"><img src="uploads/site/board-photo-aabbccdd.jpg"'));
  ok('announcement renders PDF button in .wcaa-ann__actions', annHtml.includes('<div class="wcaa-ann__actions"><a class="wcaa-btn wcaa-btn--outline wcaa-btn--md wcaa-ev__pdf" href="uploads/docs/newsletter-99887766.pdf" target="_blank" rel="noopener noreferrer"><span class="wcaa-ev__pdf-tag" aria-hidden="true">PDF</span> Read Full Notice</a></div>'));

  /* Invalid announcement photo / PDF rejected */
  const badAnnImg = clone(annPage);
  badAnnImg.sections[0].blocks[0].image = 'https://evil.example/x.png';
  v = validateContent(doc([badAnnImg]));
  ok('announcement rejects off-site image URL', v.ok === false && /\.image$/.test(v.path || ''), v);
  ok('  ...and renderer drops tampered announcement image', !renderPage(badAnnImg, SITE).includes('wcaa-ann__media'));

  const badAnnPdf = clone(annPage);
  badAnnPdf.sections[0].blocks[0].pdf = 'uploads/site/wrong.pdf';
  v = validateContent(doc([badAnnPdf]));
  ok('announcement rejects PDF outside uploads/docs/', v.ok === false && /\.pdf$/.test(v.path || ''), v);
  ok('  ...and renderer drops tampered announcement PDF', !renderPage(badAnnPdf, SITE).includes('wrong.pdf'));

  /* Unchanged existing pages have no attachment chrome */
  ok('existing live index renders zero .wcaa-ann__media or .wcaa-ev__pdf', !baseIndexHtml.includes('wcaa-ann__media') && !baseIndexHtml.includes('wcaa-ev__pdf'));
  ok('existing live events renders zero .wcaa-ev__pdf', !baseEventsHtml.includes('wcaa-ev__pdf'));
}

/* ---------- 4. admin/fields.js schema ---------- */
{
  const evFields = FIELDS.events.find((f) => f.kind === 'items').fields;
  const annFields = FIELDS.announcement;
  ok('events editor exposes image, pdf (kind=pdf), pdfLabel',
     evFields.some((f) => f.key === 'image' && f.kind === 'image')
     && evFields.some((f) => f.key === 'pdf' && f.kind === 'pdf')
     && evFields.some((f) => f.key === 'pdfLabel' && f.kind === 'text'));
  ok('announcement editor exposes image, pdf (kind=pdf), pdfLabel',
     annFields.some((f) => f.key === 'image' && f.kind === 'image')
     && annFields.some((f) => f.key === 'pdf' && f.kind === 'pdf')
     && annFields.some((f) => f.key === 'pdfLabel' && f.kind === 'text'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
