/* Tests the page generator. Run: node tools/test-pages.mjs
 *
 * Three things are being proved here, and only the third is about "does it look
 * right" — the render itself is checked against the live site by pixel diff, not
 * by a string assertion in a test file.
 *
 *   1. DETERMINISM — same content in, same bytes out. The generated .html files
 *      are committed, so a renderer that reorders anything turns every save into
 *      a noisy diff and makes `build-pages --check` useless as a drift alarm.
 *   2. DUAL-RUNTIME BYTE-MATCH — the same modules run in a context stripped of
 *      every Node-only global (no process, Buffer, require, fs, window,
 *      document) and produce byte-identical output. save.js runs these on
 *      Cloudflare Workers; the admin preview runs them in a browser. A helper
 *      that quietly reached for a Node API would render fine here and throw in
 *      production, so the check has to be a real second runtime, not a grep.
 *   3. ESCAPING UNDER REAL PAGE SHAPES — tools/test-render-escaping.mjs proves
 *      the primitives are sound in isolation; this proves the block templates
 *      actually CALL them, by pushing payloads through every officer-editable
 *      field of every block type and asserting the page comes out inert.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { renderSite, renderPage, renderBlocks, renderRegisterPage, registerableEvents, CANONICAL_REDIRECT } from '../js/blocks.js';

/* The canonical redirect is the ONE inline script the renderer emits, on every page, by design
   (see js/blocks.js). Script checks below run on the page MINUS that exact byte-string, so any
   OTHER inline script — or a mutated redirect — still fails them. */
const withoutCanon = (html) => html.replace(CANONICAL_REDIRECT, '');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail).slice(0, 300))); }
};

const site = JSON.parse(read('content/site.json'));
const content = JSON.parse(read('content/pages.json'));

/* ---------- 1. determinism ---------- */
{
  const a = renderSite(content, site);
  const b = renderSite(JSON.parse(read('content/pages.json')), JSON.parse(read('content/site.json')));
  const names = Object.keys(a);
  /* Derived from the content, not hardcoded — a count written as a literal has to
     be edited every time an officer adds a page, and the edit that "fixes the
     test" is exactly the edit that stops it noticing a page went missing. */
  ok(`renders every page in pages.json (${content.pages.length}) plus register.html`,
     names.length === content.pages.length + 1 && names.includes('register.html'), names);
  ok('two renders of the same content are byte-identical',
     names.every((n) => a[n] === b[n]),
     names.filter((n) => a[n] !== b[n]));
  ok('output contains no timestamp-shaped value',
     !/\b20\d\d-\d\d-\d\dT\d\d:/.test(Object.values(a).join('')));
}

/* ---------- 2. dual-runtime byte-match ---------- */
{
  /* Concatenate the two modules and strip the ESM syntax, so the same source can
     be evaluated as a plain script inside a bare vm context. The context is
     given NOTHING: no process, no Buffer, no require, no fs, no window, no
     document — only the JS builtins a Cloudflare Worker also has. Any reach for
     a Node API is a ReferenceError here rather than a production surprise. */
  const strip = (src) =>
    src.replace(/^import[^;]+;$/gm, '').replace(/^export (function|const|class)/gm, '$1');
  const script = '(function(){' + strip(read('js/render.js')) + '\n' + strip(read('js/blocks.js')) +
                 '\nreturn { renderSite };})()';

  // URL is one of the Web APIs a Worker has (the meeting-link allowlist parses with it); nothing Node-only.
  const sandbox = Object.assign(Object.create(null), { URL });
  let worker = null, err = null;
  try {
    worker = vm.runInNewContext(script, vm.createContext(sandbox), { timeout: 10000 });
  } catch (e) { err = e; }

  ok('modules evaluate with no Node globals available', !!worker && !err, err && String(err));
  if (worker) {
    const node = renderSite(content, site);
    const wk = worker.renderSite(content, site);
    const names = Object.keys(node);
    ok('Workers-shaped runtime produces byte-identical pages',
       names.every((n) => node[n] === wk[n]),
       names.filter((n) => node[n] !== wk[n]));
  }
  // A negative control: the sandbox really is bare, so this test could fail.
  ok('the sandbox genuinely lacks process (negative control)',
     (() => { try { vm.runInNewContext('typeof process', vm.createContext(Object.create(null))); } catch { return true; }
              return vm.runInNewContext('typeof process', vm.createContext(Object.create(null))) === 'undefined'; })());
}

/* ---------- 3. escaping under real page shapes ---------- */
{
  const XSS = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  const BAD_URL = 'javascript:alert(1)';
  const BAD_SRC = '../../etc/passwd';
  const BAD_STYLE = 'red;background:url(https://evil.example.com/x)';

  /* Every block type, every officer-editable field, all hostile at once. */
  const hostile = {
    pages: [{
      slug: 'xss',
      navHref: 'xss.html',
      title: XSS,
      hero: { variant: 'full', kicker: XSS, title: XSS, subtitle: XSS, image: BAD_SRC,
              actions: [{ label: XSS, href: BAD_URL, variant: XSS, size: XSS, icon: BAD_SRC }] },
      sections: [{
        tint: true,
        blocks: [
          { type: 'heading', kicker: XSS, title: XSS, lede: XSS, align: XSS, marginBottom: BAD_STYLE },
          { type: 'text', text: XSS, marginBottom: BAD_STYLE },
          { type: 'text', spans: [{ text: XSS, strong: true, href: BAD_URL }] },
          { type: 'buttons', id: XSS, layout: 'stack', gap: BAD_STYLE, maxWidth: BAD_STYLE,
            items: [{ label: XSS, href: BAD_URL, iconAfter: BAD_SRC }] },
          { type: 'cards', columns: 99, marker: 'icon', gap: BAD_STYLE, maxWidth: BAD_STYLE,
            items: [{ icon: BAD_SRC, title: XSS, text: XSS }] },
          { type: 'cards', columns: 2, marker: 'number',
            items: [{ n: XSS, title: XSS, text: XSS, action: { label: XSS, href: BAD_URL } }] },
          { type: 'events', gap: BAD_STYLE,
            items: [{ month: XSS, day: XSS, badge: XSS, title: XSS, time: XSS, location: XSS,
                      description: XSS, href: BAD_URL, linkLabel: XSS }] },
          { type: 'gallery', columns: 3, aspect: BAD_STYLE,
            items: [{ src: BAD_SRC, alt: XSS, caption: XSS }] },
          { type: 'list', icon: BAD_SRC, items: [XSS] },
          { type: 'officers', gap: BAD_STYLE,
            items: [{ name: XSS, role: XSS, phone: XSS, email: XSS, photo: BAD_SRC }] },
          { type: 'iconRows', layout: 'stack', marginTop: BAD_STYLE,
            items: [{ icon: BAD_SRC, lines: [[{ text: XSS, href: BAD_URL, external: true }]] }] },
          { type: 'iconRows', layout: 'inline', items: [{ icon: BAD_SRC, lines: [[{ text: XSS }]] }] },
          { type: 'contactForm', heading: XSS, submitLabel: XSS, note: XSS },
          { type: 'events', items: [
            { title: XSS, register: true, id: XSS, meetingPublic: true, meetingLink: XSS },
            { title: XSS, register: true, id: 'ok-id', meetingPublic: true, meetingLink: 'https://zoom.us/j/1"><script>alert(3)</script>' },
            { title: XSS, register: true, id: 'ok-id-2', meetingPublic: true, meetingLink: BAD_URL }] },
          { type: 'group', marginBottom: BAD_STYLE, blocks: [{ type: 'text', text: XSS }] },
          { type: 'split', columns: BAD_STYLE, gap: BAD_STYLE, maxWidth: BAD_STYLE,
            left: [{ type: 'text', text: XSS }], right: [{ type: 'text', text: XSS }] },
        ],
      }],
    }],
  };
  const hostileSite = {
    brandMark: XSS, brandSub: XSS, title: XSS, homeHref: BAD_URL,
    nav: [{ label: XSS, href: BAD_URL }, { label: XSS, href: 'about.html' }],
    navCta: { label: XSS, href: BAD_URL },
    footerLinks: [{ label: XSS, href: BAD_URL }],
    socials: [{ label: XSS, href: BAD_URL, icon: BAD_SRC }],
    copyright: XSS,
  };
  const html = withoutCanon(renderSite(hostile, hostileSite)['xss.html']);

  ok('hostile content still renders a page', typeof html === 'string' && html.length > 2000);
  /* This page carries forms, so it legitimately loads the two permitted scripts.
     What must never happen is a script the CONTENT introduced — so check the
     script tags structurally: no inline body, and no src outside the allowlist. */
  {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    const srcs = scripts.map((m) => (m[1].match(/src="([^"]+)"/) || [])[1]).filter(Boolean);
    ok('the payload introduced no script',
       scripts.every((m) => m[2].trim() === '') &&
       srcs.every((u) => u === 'js/forms.js' || u === 'js/going.js' || u === 'js/registrants.js' || u === 'https://challenges.cloudflare.com/turnstile/v0/api.js'),
       { srcs, inline: scripts.map((m) => m[2].slice(0, 30)) });
  }
  ok('the payload never becomes real markup', html.indexOf('<img src=x') === -1);
  ok('no javascript: URL survives', !/javascript:/i.test(html));
  ok('no path traversal survives', html.indexOf('..') === -1);
  ok('no attacker CSS reached a style attribute', !/evil\.example\.com/.test(html));
  ok('the payload IS present as escaped text (so the test is not passing on an empty page)',
     html.includes('&lt;script&gt;alert(2)&lt;/script&gt;'));

  /* The structural checks. A keyword scan is the WRONG instrument here and it
     cost a false failure on the first run of this file: the payload text
     `onerror=alert(1)` appears 13 times in the output as `&lt;img src=x
     onerror=alert(1)&gt;` — escaped, inside a text node, inert. What actually
     matters is not whether a scary word appears in the document, it is whether
     it appears INSIDE A TAG as an attribute. So: pull the real tags out, and
     assert about those.
     (Same mistake, same shape, as the one already documented in
     tools/test-render-escaping.mjs. Test for the structural property.) */
  const tags = html.match(/<[a-z][^>]*>/gi) || [];
  const unbalanced = tags.filter((t) => (t.match(/"/g) || []).length % 2 !== 0);
  ok('every tag has balanced attribute quotes', unbalanced.length === 0, unbalanced.slice(0, 3));
  /* Parse attribute NAMES rather than scanning the tag text.
     ⛔ A bare /\son[a-z]+=/ scan reports a false positive the moment a payload
     lands inside an attribute VALUE: data-success="&lt;img src=x onerror=..." is
     one attribute whose value happens to contain those characters, escaped and
     inert. The name/value regex below consumes each quoted value whole, so it
     can only ever match a real attribute name. Verified by hand on the rendered
     <form>: six attributes, none beginning "on", quotes balanced. */
  const attrNames = (tag) => [...tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"[^"]*"/g)].map((m) => m[1]);
  const handlers = tags.filter((t) => attrNames(t).some((n) => /^on/i.test(n)));
  ok('no tag carries an event-handler attribute', handlers.length === 0, handlers.slice(0, 2));
  // Control: the extractor really does see attributes, so this cannot pass by finding none.
  ok('the attribute extractor works (control)',
     attrNames('<a class="x" href="y" onclick="z">').join(',') === 'class,href,onclick');
  const styled = tags.filter((t) => /style="[^"]*(url\(\s*['"]?https?:|expression\()/i.test(t));
  ok('no style attribute fetches a remote resource', styled.length === 0, styled.slice(0, 3));

  ok('an unknown block type renders nothing', renderBlocks([{ type: 'constructor' }, { type: 'evil' }]) === '');
  ok('a prototype-polluting type name is not callable',
     renderBlocks([{ type: '__proto__' }, { type: 'toString' }, { type: 'hasOwnProperty' }]) === '');
  ok('a non-array block list renders nothing', renderBlocks('<script>') === '' && renderBlocks(null) === '');
}

/* ---------- 4. the real pages actually contain their content ---------- */
{
  /* Fail-closed rendering means a typo'd block type disappears silently. These
     landmarks are the alarm: if a block stops rendering, a page loses a section
     and nothing else would say so. */
  const p = renderSite(content, site);
  const has = (file, needle) => ok(`${file} contains ${JSON.stringify(needle.slice(0, 42))}`,
                                   p[file] && p[file].includes(needle));

  has('index.html', 'A Community of Window Covering Professionals');
  has('index.html', 'class="wcaa-ann');              // the announcement banner (home, first section)
  has('index.html', 'uploads/wcaa-instagram-photos/33_DO1oSklDkk7_1.webp');
  has('index.html', 'Take your business to new heights');
  has('about.html', 'Mission Statement');
  has('about.html', 'To aid in the success and profitability of our members');
  has('index.html', 'Marie Weaverling');   // the board-transition note moved to the home page
  has('events.html', 'Membership Drive');
  has('gallery.html', 'Photos From Around the Chapter');
  has('contact.html', 'We&#39;d like to communicate with you!');
  has('contact.html', 'name="message"');
  has('join.html', 'active WCAA National membership');
  has('join.html', 'Corporate Membership Dues (Includes 2 Members)');
  has('dues.html', 'Denise Canney');
  has('dues.html', 'Doylestown, PA 18902');
  has('dues.html', 'src="uploads/site/venmo-qr-irma-hanisch.webp"');
  has('dues.html', 'alt="Venmo QR code for @Irma-Hanisch"');
  has('join.html', 'href="dues.html"');
  has('404.html', 'We couldn’t find that page');
  has('404.html', 'Contact the Chapter');
  /* Match the class EXACTLY. A bare /wcaa-nav__link/ also matches the container's
     `wcaa-nav__links`, which counts one link too many — the same substring-vs-
     structure mistake this suite catches elsewhere, made here in the test itself. */
  ok('404.html still carries the full nav, so a lost visitor can get out',
     (p['404.html'].match(/class="wcaa-nav__link"/g) || []).length === site.nav.length,
     { found: (p['404.html'].match(/class="wcaa-nav__link"/g) || []).length, expected: site.nav.length });

  /* Who's going: each event you can register for gets an EMPTY, hidden slot that js/going.js
     fills at view time. Names must never be in the generated page (it is committed, publicly). */
  {
    const ev = p['events.html'];
    const slots = [...ev.matchAll(/<p class="wcaa-ev__going" data-going="([^"]*)" hidden><\/p>/g)].map((m) => m[1]);
    const ids = Object.keys(registerableEvents(content));
    ok(`events.html has one empty who’s-going slot per event taking registrations (${ids.length})`,
       JSON.stringify(slots.slice().sort()) === JSON.stringify(ids.slice().sort()), { slots, ids });
    ok('...and no slot anywhere carries text', (ev.match(/data-going=/g) || []).length === slots.length);
    ok('the editor preview does not load the who’s-going script',
       !renderPage(content.pages.find((pg) => pg.slug === 'events'), site, { edit: true }).includes('js/going.js'));
  }
  const navHrefs = site.nav.map((l) => l.href);
  /* The two allowed scripts, and only on a page that carries a form. Turnstile
     needs JavaScript, so a bot-gated form has no JS-free path — but that is no
     reason for the other pages to pay for it, so this is asserted PER PAGE.
     ⛔ Not "does the site ship JS" but "which page ships what": a site-wide check
     would have gone quietly permissive the moment one page needed a script. */
  const ALLOWED_SRC = [
    'https://challenges.cloudflare.com/turnstile/v0/api.js',
    'js/forms.js',
  ];
  /* ...plus js/going.js, and ONLY on a page with an event people can register for (it fills
     that card's "who's going" slot from /api/attendees). */
  const GOING_SRC = 'js/going.js';
  /* ...and js/registrants.js, ONLY on a page with a "List of registrants" button (the same
     register-taking events). It powers that button's dialog, from /api/registrants. */
  const REGISTRANTS_SRC = 'js/registrants.js';
  for (const [name, full] of Object.entries(p)) {
    const head = full.slice(0, full.indexOf('</head>'));
    ok(`${name} carries the canonical redirect exactly once, in <head>`,
       full.split(CANONICAL_REDIRECT).length === 2 && head.includes(CANONICAL_REDIRECT));
    const html = withoutCanon(full);
    /* register.html carries its events as an inert JSON data block (type="application/json" is
       never executed). That is the only non-empty script element allowed, and only there. */
    const all = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    const data = all.filter((m) => /type="application\/json"/.test(m[1]));
    const scripts = all.filter((m) => !/type="application\/json"/.test(m[1]));
    const hasForm = /<form\b/i.test(html);
    ok(`${name} has no inline script and no event-handler attributes`,
       scripts.every((m) => m[2].trim() === '') && !/ on[a-z]+=/i.test(html),
       scripts.map((m) => m[2].slice(0, 40)));
    ok(`${name} carries ${name === 'register.html' ? 'exactly one JSON data block' : 'no JSON data block'}`,
       data.length === (name === 'register.html' ? 1 : 0), data.length);
    const srcs = scripts.map((m) => (m[1].match(/src="([^"]+)"/) || [])[1]).filter(Boolean);
    const hasGoing = html.includes(' data-going="');
    const hasRegistrants = html.includes(' data-registrants="');
    ok(`${name} loads only permitted scripts`,
       srcs.every((u) => ALLOWED_SRC.includes(u) || (hasGoing && u === GOING_SRC) || (hasRegistrants && u === REGISTRANTS_SRC)), srcs);
    ok(`${name} loads the who's-going script exactly when it has a who's-going slot`,
       srcs.includes(GOING_SRC) === hasGoing && srcs.filter((u) => u === GOING_SRC).length <= 1, { hasGoing, srcs });
    ok(`${name} loads the registrant-list script exactly when it has a registrant-list button`,
       srcs.includes(REGISTRANTS_SRC) === hasRegistrants && srcs.filter((u) => u === REGISTRANTS_SRC).length <= 1, { hasRegistrants, srcs });
    if (hasForm) {
      ok(`${name} has a form, so it loads both form scripts`,
         ALLOWED_SRC.every((u) => srcs.includes(u)), srcs);
    } else {
      ok(`${name} has no form, so it ships no FORM script`, !srcs.some((u) => ALLOWED_SRC.includes(u)), srcs);
      if (!hasGoing && !hasRegistrants) ok(`${name} has no form and no event to register for, so it ships NO script at all`, scripts.length === 0, srcs);
    }
    /* A page highlights its own nav link, and only pages that ARE in the nav can.
       join.html and 404.html are reachable but not nav entries, so zero is right
       for them — derived from site.json rather than a list of exceptions. */
    const page = content.pages.find((pg) => pg.slug + '.html' === name);
    // register.html isn't a content page; it files itself under Events.
    const expected = navHrefs.includes(page ? page.navHref : 'events.html') ? 1 : 0;
    ok(`${name} marks its own nav link active (${expected})`,
       (html.match(/wcaa-nav__link--active/g) || []).length === expected);
  }
  ok('every gallery image has an alt attribute',
     (p['gallery.html'].match(/<img /g) || []).length === (p['gallery.html'].match(/<img [^>]*alt="/g) || []).length);
  // Counts come from the content: the officer adds events and photos, so a hardcoded number goes stale.
  /* titled: the renderer skips an event with no title, so those are not on the page */
  const itemsOf = (slug, type, titled) => { let n = 0; (function walk(bs) { for (const b of bs || []) {
    if (b && b.type === type) n += (b.items || []).filter((it) => !titled || (it && it.title)).length; walk(b && b.blocks); walk(b && b.left); walk(b && b.right); } })(
    content.pages.find((pg) => pg.slug === slug).sections.flatMap((sec) => sec.blocks || [])); return n; };
  const photos = itemsOf('gallery', 'gallery'), events = itemsOf('events', 'events', true);
  ok(`gallery renders all ${photos} photos`, photos > 0 && (p['gallery.html'].match(/<figure /g) || []).length === photos);
  ok(`events page renders all ${events} events`, events > 0 && (p['events.html'].match(/<article /g) || []).length === events);
}

/* ---------- 5. the Turnstile widget is gated on a configured site key ---------- */
{
  const page = content.pages.find((pg) => pg.slug === 'contact');
  /* ⛔ Build the keyless case EXPLICITLY. This used to pass `site` straight through
     and call it "no key configured", which was true only because site.json happened
     not to have one yet — so the moment the real key was configured the test failed,
     having never actually tested the gate it is named after. A fixture that depends
     on production config is not a fixture. */
  const { turnstileSiteKey: _configured, ...siteNoKey } = site;
  const withoutKey = renderPage(page, siteNoKey);
  ok('no site key configured means NO widget is rendered',
     !withoutKey.includes('cf-turnstile'), withoutKey.slice(withoutKey.indexOf('<form'), 200));

  /* ...and the live configuration is now itself under test, in the other direction:
     the deployed site must actually carry a widget on every page that has a form. */
  const live = renderSite(content, site);
  const formPages = Object.entries(live).filter(([, h]) => h.includes('data-endpoint='));
  ok('the CONFIGURED key renders a widget on every page that carries a form',
     formPages.length > 0 && formPages.every(([, h]) => h.includes('class="cf-turnstile"')),
     formPages.map(([n, h]) => `${n}:${h.includes('cf-turnstile')}`));

  const withKey = renderPage(page, { ...site, turnstileSiteKey: '0x4AAAAAAABkMYinukE8nzYS' });
  ok('a configured site key renders the widget',
     withKey.includes('class="cf-turnstile" data-sitekey="0x4AAAAAAABkMYinukE8nzYS"'), 'missing');
  ok('the widget sits inside the form', withKey.indexOf('cf-turnstile') > withKey.indexOf('<form') &&
     withKey.indexOf('cf-turnstile') < withKey.indexOf('</form>'));

  /* A malformed key must render NOTHING rather than an empty widget: an empty
     widget looks like a working form, submits with no token, and is refused by an
     endpoint that fails closed — leaving an officer debugging a form that is
     "broken" for no visible reason. */
  for (const bad of ['', '   ', 'has spaces', '<script>', 'x', 'a'.repeat(200)]) {
    ok(`a malformed site key ${JSON.stringify(bad.slice(0, 12))} renders no widget`,
       !renderPage(page, { ...site, turnstileSiteKey: bad }).includes('cf-turnstile'));
  }

  // The form still posts to the endpoint either way — the gate is the widget, not the form.
  ok('the form targets /api/contact with or without a key',
     withoutKey.includes('data-endpoint="/api/contact"') && withKey.includes('data-endpoint="/api/contact"'));

}

/* ---------- 5b. registration + meeting links on the event card, and register.html ---------- */
{
  const card = (e) => renderBlocks([{ type: 'events', items: [Object.assign({ month: 'Oct', day: '14', title: 'Fall Tour' }, e)] }], site);
  ok('an event taking registration gets a Register button to register.html?event=<id>',
     card({ register: true, id: 'oct-14-fall-tour' }).includes('href="register.html?event=oct-14-fall-tour">Register for this event</a>'));
  ok('...but not with registration off', !card({ register: false, id: 'oct-14-fall-tour' }).includes('register.html'));
  ok('...and not with an id that isn’t a valid registration id', !card({ register: true, id: 'Bad Id' }).includes('register.html'));
  /* "List of registrants": a sibling button on exactly the events that take registration. It
     carries only the event id + title — never the meeting link, public or private (that is read
     from D1 at view time by /api/registrants, behind the gate). */
  ok('an event taking registration also gets a "View who’s going" button carrying its id',
     card({ register: true, id: 'oct-14-fall-tour' }).includes('data-registrants="oct-14-fall-tour"') &&
     card({ register: true, id: 'oct-14-fall-tour' }).includes('>View who’s going</button>'));
  /* In person vs online (officer notes 2026-10-27): only an online event's button is marked, so only
     it can ever turn into "View the meeting link" (js/registrants.js). */
  const btnOf = (e) => (card(e).match(/<button[^>]*data-registrants[^>]*>/) || [''])[0];
  ok('an IN-PERSON event’s button is not marked online',
     !btnOf({ register: true, id: 'a', badge: 'In Person', location: 'Barrel and Roost' }).includes('data-online'));
  ok('a Zoom / webinar event’s button IS marked online (by its tag or place)',
     btnOf({ register: true, id: 'b', badge: 'Zoom' }).includes('data-online="1"') &&
     btnOf({ register: true, id: 'c', location: 'Live webinar' }).includes('data-online="1"'));
  ok('an event save.js flagged as having a private link is marked online, and the link is still absent',
     btnOf({ register: true, id: 'd', online: true }).includes('data-online="1"') && !/zoom\.us/.test(btnOf({ register: true, id: 'd', online: true })));
  ok('...it is NOT present when registration is off', !card({ register: false, id: 'oct-14-fall-tour' }).includes('data-registrants='));
  ok('...nor with an id that isn’t a valid registration id', !card({ register: true, id: 'Bad Id' }).includes('data-registrants='));
  const registrantsBtn = (e) => (card(e).match(/<button[^>]*data-registrants[\s\S]*?<\/button>/) || [''])[0];
  ok('the registrants button carries no meeting link, public or private (id/title/public turnstile key only)',
     !/https:|zoom|REGSECRET/i.test(registrantsBtn({ register: true, id: 'x-2', meetingPublic: false, meetingLink: 'https://zoom.us/j/REGSECRET' })) &&
     !/https:|zoom|PUBSECRET/i.test(registrantsBtn({ register: true, id: 'x-3', meetingPublic: true, meetingLink: 'https://zoom.us/j/PUBSECRET' })));
  ok('...and not with no id at all', !card({ register: true }).includes('register.html'));
  ok('a meeting link shown to everyone renders “Join the meeting” on the card',
     card({ meetingPublic: true, meetingLink: 'https://us02web.zoom.us/j/123' }).includes('href="https://us02web.zoom.us/j/123" target="_blank" rel="noreferrer">Join the meeting</a>'));
  /* ⛔ The private case: nothing about the link may reach published HTML. */
  const priv = card({ register: true, id: 'x-1', meetingPublic: false, meetingLink: 'https://zoom.us/j/999SECRET' });
  ok('a PRIVATE meeting link appears nowhere on the card', !priv.includes('999SECRET') && !priv.includes('Join the meeting'));
  ok('a public link that isn’t Zoom/Meet/Teams renders no button',
     !card({ meetingPublic: true, meetingLink: 'https://evil.example.com/j/1' }).includes('Join the meeting'));

  const reg = (items, pages) => renderRegisterPage({ pages: pages || [{ slug: 'events', sections: [{ blocks: [{ type: 'events', items }] }] }] }, site);
  const json = (html) => JSON.parse(html.match(/<script type="application\/json" id="reg-events">([\s\S]*?)<\/script>/)[1]);
  const two = reg([{ title: 'Fall Tour', month: 'Oct', day: '14', time: '6 PM', location: 'Philadelphia', register: true, id: 'fall' },
                   { title: 'Not taking sign-ups', register: false, id: 'nope' }]);
  ok('register.html lists exactly the events taking registration', JSON.stringify(Object.keys(json(two))) === '["fall"]', json(two));
  ok('...with the details the page shows', json(two).fall.when === 'Oct 14 · 6 PM' && json(two).fall.where === 'Philadelphia', json(two).fall);
  ok('register.html never carries a meeting link, private or public',
     !reg([{ title: 'T', register: true, id: 't', meetingPublic: true, meetingLink: 'https://zoom.us/j/LEAK' }]).includes('LEAK'));
  const hostileTitle = '</script><script>alert(1)</script>';
  const h = reg([{ title: hostileTitle, register: true, id: 'h' }]);
  ok('an event title cannot close the JSON block (< is escaped)',
     h.split('</script>').length === h.split('<script').length && json(h).h.title === hostileTitle);
  ok('register.html has the three fields, with the right phone keyboards',
     /name="name" type="text" autocomplete="name"/.test(two) && /name="email" type="email" autocomplete="email" inputmode="email" required/.test(two) &&
     /name="phone" type="tel" autocomplete="tel" inputmode="tel"/.test(two) && (two.match(/class="wcaa-field__input"/g) || []).length === 3);
  ok('register.html carries the honeypot and the privacy notice',
     two.includes('name="website" tabindex="-1"') && two.includes('Your email and phone go only to the WCAA NJ/SE-PA chapter for this event. ' +
       'Your name appears on the events page only if you tick the box above.'));
  /* Being listed on the events page is OPT-IN (Armani-approved 2026-10-08): the box exists, and it
     is not ticked until the person ticks it. */
  const optin = (two.match(/<input[^>]*name="list_name"[^>]*>/) || [''])[0];
  ok('register.html offers the “show my name” checkbox', /type="checkbox"/.test(optin) && /value="on"/.test(optin), optin);
  ok('...and it starts UNTICKED', optin !== '' && !/\bchecked\b/i.test(optin), optin);
  ok('...and its wording says exactly what is shown', two.includes('Show my first name and last initial on the events page'));
  ok('register.html’s “back” goes to the Events page when there is one, else home',
     two.includes('href="events.html">Back to the events</a>') &&
     reg([{ title: 'T', register: true, id: 't' }], [{ slug: 'index', sections: [{ blocks: [{ type: 'events', items: [{ title: 'T', register: true, id: 't' }] }] }] }]).includes('href="index.html">Back to the events</a>'));
}

/* ---------- 6. no interactive element that does nothing when clicked ---------- */
{
  /* Why this exists: join.html shipped three membership-payment buttons with no
     href, no form and no handler, on a page whose own copy tells the visitor
     twice to "use these buttons to join or renew". Nothing caught it, because
     the page was a FAITHFUL render of the prototype — the prototype's Button had
     no destination either. Pixel fidelity cannot catch a dead button: it looks
     exactly like a live one. Only behaviour can.
     Fail-closed on the WHOLE site, not just the page the defect was found on. */

  /* The three known-dead buttons, kept as an explicit list rather than an
     exemption for join.html, so this is a record of an open question and not a
     hole. Where chapter dues are actually paid (and how much) is a fact only the
     chapter holds, and wiring a payment button spends someone's money — raised
     with judge #8724, waiting on Armani. When the URLs land these entries go
     away and the list should end up empty. */
  /* Empty, and that is the point: the three membership-dues buttons that used to
     live here now link to contact.html, so the list has done its job. Kept rather
     than deleted so the next inert control lands in a slot that already exists. */
  const KNOWN_DEAD = [];

  /* Read the href by attribute NAME. A substring test for `href` also matches
     the `href` inside an onclick or a data- value, which is the exact
     substring-vs-structure mistake this suite exists to catch. */
  const attrOf = (tag, name) => {
    for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g)) {
      if (m[1].toLowerCase() === name) return m[2];
    }
    return null;
  };
  const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  const FORMS_JS = readFileSync(join(ROOT, 'js/forms.js'), 'utf8');
  const inertIn = (html) => {
    const dead = [];
    /* A button is live only if it submits a form the site can actually send.
       forms.js handles form[data-endpoint]; anything else is decoration. */
    const wired = html.includes('data-endpoint=') && html.includes('js/forms.js');
    /* The "List of registrants" button is wired by js/registrants.js the same way a submit is
       wired by js/forms.js: its data-registrants attribute + the script actually loaded = live.
       A data-registrants button on a page that did NOT load the script is still dead. */
    const registrantsWired = html.includes(' data-registrants="') && html.includes('js/registrants.js');
    for (const m of html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)) {
      const openTag = '<button' + m[1] + '>';
      const type = attrOf(openTag, 'type') || 'submit';
      /* A button js/forms.js wires BY ID (register.html's "Register someone else"): live only if the
         page loads forms.js AND forms.js really attaches a click handler to that id. */
      const id = attrOf(openTag, 'id');
      const live = (type === 'submit' && wired) ||
                   (attrOf(openTag, 'data-registrants') !== null && registrantsWired) ||
                   (id !== null && html.includes('js/forms.js') && FORMS_JS.includes("getElementById('" + id + "').addEventListener('click'"));
      if (!live) dead.push(strip(m[2]));
    }
    for (const m of html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)) {
      /* A link rendered `hidden` can't be seen or clicked. register.html's "Join the meeting"
         is one: js/forms.js gives it the href from the server's reply and only then shows it. */
      if (/(^|\s)hidden(\s|$)/.test(m[1])) continue;
      const href = attrOf('<a ' + m[1] + '>', 'href');
      if (href === null || href.trim() === '' || href.trim() === '#') dead.push(strip(m[2]));
    }
    return dead;
  };

  const pages = renderSite(content, site);
  const unexpected = [];
  for (const [file, html] of Object.entries(pages)) {
    for (const label of inertIn(html)) {
      if (!KNOWN_DEAD.includes(label)) unexpected.push(`${file}: ${label}`);
    }
  }
  ok('no NEW element on any page looks clickable and does nothing',
     unexpected.length === 0, unexpected);

  /* ⛔ The assertion above is absence-only, and an absence-only check passes
     hardest when the instrument is broken — a detector that finds nothing at all
     reports a clean site. So prove it still FIRES. */
  ok('control: the detector catches a button with no destination',
     inertIn('<button type="button">Pay Now</button>').length === 1);
  ok('control: the detector catches an empty href',
     inertIn('<a href="#">Join</a>').length === 1);
  ok('control: a real link is NOT flagged',
     inertIn('<a href="join.html">Join</a>').length === 0);
  ok('control: a submit inside a wired form is NOT flagged',
     inertIn('<script src="js/forms.js"></script><form data-endpoint="/api/contact">' +
             '<button type="submit">Send</button></form>').length === 0);
  /* ...and the same submit is flagged when nothing can send it. */
  ok('control: a submit with no endpoint IS flagged',
     inertIn('<form><button type="submit">Send</button></form>').length === 1);
  /* ...and the registrant-list button: live only when its script is actually loaded. */
  ok('control: a registrant-list button IS live when js/registrants.js is loaded',
     inertIn('<script src="js/registrants.js"></script>' +
             '<button type="button" data-registrants="x">List of registrants</button>').length === 0);
  ok('control: the same button with NO script IS flagged as inert',
     inertIn('<button type="button" data-registrants="x">List of registrants</button>').length === 1);

  /* The dues controls must still be REACHABLE, not merely non-inert -- deleting
     them would also satisfy the assertion above. */
  ok('the three dues controls are present and each points at a real page',
     ['Individual Membership Dues', 'Corporate Membership Dues (Includes 2 Members)',
      'Add-on Employee (Corporate Members Only)'].every((label) => {
       const m = pages['join.html'].match(new RegExp('<a ([^>]*)>' + label.replace(/[()]/g, '\\$&') + '</a>'));
       return m && /href="dues\.html"/.test(m[1]);
     }), pages['join.html'].match(/<a [^>]*wcaa-btn--full[^>]*>/g));
}

/* ---------- editor mode (admin preview click-to-edit) ----------
   Every data-edit path must resolve — with the SAME walk admin/app.js uses (containerAt/
   blockAt) — to a block of the advertised type, or a click on the page opens the wrong form.
   And without { edit: true } there must be no trace of it: published bytes can't change. */
{
  const resolve = (page, path) => {
    let list = page.sections[path.section].blocks;
    for (const step of path.chain.slice(0, -1)) list = list[step.index][step.key];
    return list[path.chain[path.chain.length - 1].index];
  };
  const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  let tagged = 0, nested = 0, wrong = [];
  for (const page of content.pages) {
    const html = renderPage(page, site, { edit: true });
    for (const m of html.matchAll(/data-edit="([^"]+)" data-edit-type="([^"]*)"/g)) {
      const path = JSON.parse(unesc(m[1]));
      let block = null;
      try { block = resolve(page, path); } catch { /* a path into nowhere: counted as wrong below */ }
      tagged++;
      if (path.chain.length > 1) nested++;
      if (!block || block.type !== m[2]) wrong.push(page.slug + ' ' + m[1]);
    }
    ok(`${page.slug}: published render carries no editor markup`,
       !/data-edit|wcaa-edit-empty/.test(renderPage(page, site)) && renderPage(page, site) === renderPage(page, site, { edit: false }));
  }
  const blockCount = (bs) => (bs || []).reduce((n, b) => n + 1 + blockCount(b.blocks) + blockCount(b.left) + blockCount(b.right), 0);
  const total = content.pages.reduce((n, p) => n + (p.sections || []).reduce((m, s) => m + blockCount(s.blocks), 0), 0);
  ok(`every block on every page is clickable (${tagged}/${total})`, tagged === total, { tagged, total });
  ok('...including blocks nested in groups and split columns', nested > 0, { nested });
  ok('every click path resolves to the block it claims to be', wrong.length === 0, wrong.slice(0, 3));
  const home = renderPage(content.pages.find((p) => p.slug === 'index'), site, { edit: true });
  /* The live home page no longer has an events list (officer notes 2026-10-27: events live on the
     Events page only), so the stand-in is checked on a page built for it. */
  const emptyEv = renderPage({ slug: 't', title: 'T', sections: [{ blocks: [{ type: 'split', left: [{ type: 'heading', title: 'H' }],
    right: [{ type: 'events', items: [] }] }] }] }, site, { edit: true });
  ok('an EMPTY events block gets a visible, clickable stand-in in the editor',
     /data-edit-type="events"[^>]*class="wcaa-edit-empty"[^>]*>No events listed yet/.test(emptyEv));
  ok('...and clicking it adds an event (data-add points at its items)',
     /data-edit-type="events" data-add="sections\.\d+\.blocks\.\d+\.right\.\d+\.items"/.test(emptyEv));
  const emptyAnn = renderPage({ slug: 't', title: 'T', sections: [{ blocks: [{ type: 'announcement', title: '', text: '' }] }] }, site, { edit: true });
  ok('an EMPTY announcement shows nothing on the site but a clickable stand-in in the editor',
     /data-edit-type="announcement"[^>]*class="wcaa-edit-empty"/.test(emptyAnn) &&
     !renderPage({ slug: 't', title: 'T', sections: [{ blocks: [{ type: 'announcement', title: '', text: '' }] }] }, site).includes('wcaa-ann'));

  /* In-place editing: every data-f / data-item / data-add path must resolve on the page object
     with the SAME dotted walk admin/app.js getAt() does, and a data-f must land on TEXT whose
     value is what the element shows — or typing on the page writes into the wrong field. */
  const getAt = (root, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), root);
  let fields = 0, items = 0, adds = 0, bad = [];
  for (const page of content.pages) {
    const html = renderPage(page, site, { edit: true });
    for (const m of html.matchAll(/<([a-z0-9]+)[^>]* data-f="([^"]+)"[^>]*>([^<]*)</g)) {
      fields++;
      const v = getAt(page, unesc(m[2]));
      const shown = m[3].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      if (typeof v !== 'string' || shown !== v) bad.push(page.slug + ' ' + m[2]);
    }
    for (const m of html.matchAll(/data-item="([^"]+)"/g)) { items++; const v = getAt(page, m[1]); if (!v || typeof v !== 'object') bad.push(page.slug + ' item ' + m[1]); }
    for (const m of html.matchAll(/data-add="([^"]+)"/g)) {
      adds++;
      const block = getAt(page, m[1].replace(/\.items$/, ''));
      if (!block || !/\.items$/.test(m[1])) bad.push(page.slug + ' add ' + m[1]);
    }
    const pub = renderPage(page, site);
    if (/data-f=|data-item=|data-add=|data-hero|wcaa-edit-add/.test(pub)) bad.push(page.slug + ' published carries editor markup');
  }
  ok(`every typeable field resolves to the text it shows (${fields} fields, ${items} items, ${adds} add buttons)`,
     bad.length === 0 && fields > 40 && items > 5 && adds > 3, bad.slice(0, 4));
  const events = renderPage(content.pages.find((p) => p.slug === 'events'), site, { edit: true });
  ok('an event’s title, date, time, place and description are each typeable',
     ['title', 'month', 'day'].every((k) => new RegExp('data-f="sections\\.\\d+\\.blocks\\.\\d+\\.items\\.0\\.' + k + '"').test(events)));
  ok('the hero is clickable and its title typeable in the editor', home.includes(' data-hero') && home.includes('data-f="hero.title"'));
}

/* ---------- log out lives in the editor only ----------
   Members never sign in, so nothing they load may carry a log-out control or touch the session.
   Checks what is actually served (the committed pages + the scripts they load), not just a fresh
   render, and pairs it with a presence check on the editor so a broken pattern can't pass on zero. */
{
  const LOGOUT = /api\/logout|id="logout"|wcaa_session/;
  const served = [...readdirSync(ROOT).filter((f) => f.endsWith('.html')), ...readdirSync(join(ROOT, 'js')).map((f) => 'js/' + f)];
  const leaking = served.filter((f) => LOGOUT.test(read(f)));
  const rendered = Object.entries(renderSite(content, site)).filter(([, h]) => LOGOUT.test(h)).map(([n]) => n);
  ok(`no public page or script has a log-out control or touches the session (${served.length} files)`,
     served.length > 10 && leaking.length === 0 && rendered.length === 0, [...leaking, ...rendered]);
  ok('the editor does have one (control: the pattern can match)',
     LOGOUT.test(read('admin/index.html')) && LOGOUT.test(read('admin/app.js')));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
