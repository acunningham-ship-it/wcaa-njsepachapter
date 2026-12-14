/* Validates content/pages.json BEFORE it is committed and rendered.
 *
 * Runs in both runtimes (Workers + Node), same rules as js/render.js.
 *
 * ⛔ WHY THIS EXISTS WHEN THE RENDERER ALREADY FAILS CLOSED. blocks.js drops an
 * unrecognised block silently — the correct behaviour for something being SERVED,
 * because a typo must never become markup. But it is the wrong behaviour for
 * something being SAVED: an officer who mistypes a block type would press Save,
 * get a cheerful "saved", and discover a week later that a section vanished. The
 * renderer protects the visitor; this protects the officer's work. Same reason
 * Denise's site puts the validator on the save path rather than trusting the
 * client — the admin UI is a convenience, the endpoint is the trust boundary.
 *
 * It rejects with a PATH (pages[2].sections[0].blocks[3].type) because "invalid
 * content" is not a message anyone can act on.
 *
 * It does NOT check for XSS. Escaping happens at render, on every value, whether
 * or not it passed through here — a validator that tried to decide what is
 * "safe text" would be sanitise-at-storage by another name, and would have to
 * guess every context the value later lands in.
 */
import { BLOCK_TYPES, EVENT_ID, eventItems } from './blocks.js';
import { safeMeetingUrl, safeSrc, safeHref, safeVideoSrc, safePdf, videoEmbed } from './render.js';

/* A slug becomes a filename. Leading digit allowed so "404" can exist; no dots
   and no slashes, so it cannot traverse or pick its own extension. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
/* Generated pages that are not in pages.json (js/blocks.js renderSite). A content page with the
   same slug would overwrite one, so the names are taken. */
const RESERVED_SLUGS = ['register'];

/* Keys whose value is rendered as TEXT. They must be scalars.
   esc() stringifies whatever it is given, so a block that arrives with
   `title: {}` — an admin-UI bug, or a hand-edited file — validates as perfectly
   good JSON and then publishes the words "[object Object]" onto a live page.
   Checking storability alone does not catch that, because a nested object IS
   storable; the value is well-formed and still wrong. */
const TEXT_KEYS = [
  'title', 'text', 'label', 'caption', 'alt', 'kicker', 'lede', 'name', 'role', 'note',
  'heading', 'month', 'day', 'badge', 'time', 'location', 'description', 'submitLabel',
  'n', 'phone', 'email', 'src', 'href', 'icon', 'iconAfter', 'id', 'type', 'slug', 'meetingLink', 'image', 'video',
  'videoFile', 'tone', 'linkLabel', 'imageAlt', 'pdf', 'pdfLabel',
];

function checkTextKeys(value, path) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const bad = checkTextKeys(value[i], `${path}[${i}]`);
      if (bad) return bad;
    }
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (TEXT_KEYS.indexOf(key) !== -1 && v !== null && v !== undefined && typeof v === 'object') {
      return err(`${path}.${key}`, 'must be text, not a list or a group of values.');
    }
    const bad = checkTextKeys(v, `${path}.${key}`);
    if (bad) return bad;
  }
  return null;
}

/* Caps. None of these is a security boundary on its own — they stop one bad
   paste turning into a repo commit nobody can review or a page nobody can load. */
const LIMITS = {
  bytes: 512 * 1024,   // whole document
  pages: 60,
  sections: 40,        // per page
  blocks: 80,          // per section, and per nested container
  items: 200,          // per block (gallery photos, events, buttons…)
  string: 8000,        // any single string
  depth: 4,            // group/split nesting
};

const err = (path, message) => ({ ok: false, path, error: message });

function checkStrings(value, path, out) {
  if (typeof value === 'string') {
    if (value.length > LIMITS.string) return err(path, `is longer than ${LIMITS.string} characters.`);
    return null;
  }
  if (Array.isArray(value)) {
    if (value.length > LIMITS.items) return err(path, `has more than ${LIMITS.items} entries.`);
    for (let i = 0; i < value.length; i++) {
      const bad = checkStrings(value[i], `${path}[${i}]`, out);
      if (bad) return bad;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const bad = checkStrings(value[key], `${path}.${key}`, out);
      if (bad) return bad;
    }
    return null;
  }
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return null;
  return err(path, 'is not a value we can store (only text, numbers, true/false and lists).');
}

/* The sample text admin/fields.js BLOCK_DEFAULTS seeds a new block with. It exists so a new
   block renders something in the preview — never so it ships: the first officer save (1feb57e)
   published a "Jan 1 / New event" card to the live homepage. [field, sample] per type, checked
   on the block itself and on each of its items. */
const SAMPLES = {
  heading: ['title', 'New heading'],
  text: ['text', 'New paragraph.'],
  buttons: ['label', 'Button'],
  cards: ['title', 'Card'],
  events: ['title', 'New event'],
  officers: ['name', 'Name'],
  announcement: ['title', 'New announcement'],
};

/* Registration and meeting links on one event. The messages are for an officer: they say what
   to do, not what the field is called. */
function checkEvent(e, p) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const hasId = e.id !== undefined && e.id !== '';
  if (hasId && (typeof e.id !== 'string' || !EVENT_ID.test(e.id))) {
    return err(p + '.id', 'has a registration id that isn’t valid (lowercase letters, numbers and hyphens).');
  }
  for (const key of ['register', 'meetingPublic', 'online']) {
    if (e[key] !== undefined && typeof e[key] !== 'boolean') return err(`${p}.${key}`, 'must be ticked or unticked.');
  }
  /* The event's picture must be a file this site holds (the same rule the renderer applies),
     and say so instead of quietly rendering nothing. */
  if (e.image !== undefined && e.image !== '' && (typeof e.image !== 'string' || !safeSrc(e.image))) {
    return err(p + '.image', 'isn’t a picture on this site. Use “Choose a photo…” to add one.');
  }
  if (e.pdf !== undefined && e.pdf !== '' && (typeof e.pdf !== 'string' || !safePdf(e.pdf))) {
    return err(p + '.pdf', 'isn’t a PDF on this site. Use “Choose a PDF…” to add one, or clear it.');
  }
  if (e.pdfLabel !== undefined && e.pdfLabel !== '' && (typeof e.pdfLabel !== 'string' || e.pdfLabel.length > 120)) {
    return err(p + '.pdfLabel', 'must be short text (120 characters or fewer).');
  }
  if (e.register && !hasId) return err(p, 'takes registrations but has no registration id. Reopen it in the editor and save again.');
  const link = typeof e.meetingLink === 'string' ? e.meetingLink.trim() : '';
  if (e.meetingLink !== undefined && typeof e.meetingLink !== 'string') return err(p + '.meetingLink', 'must be a link.');
  if (link && !safeMeetingUrl(link)) {
    return err(p + '.meetingLink', 'isn’t a meeting link we can use. Paste the full Zoom, Google Meet or Microsoft Teams link, starting with https://');
  }
  /* A private link is shown only to people who register, so with registration off nobody would
     ever see it — say so instead of saving a link that silently goes nowhere. */
  if (link && !e.meetingPublic && !e.register) {
    return err(p, 'has a meeting link but doesn’t take registrations, so nobody would see it. Turn on registration, or tick “Show the meeting link to everyone”.');
  }
  return null;
}

function checkBlocks(blocks, path, depth) {
  if (!Array.isArray(blocks)) return err(path, 'must be a list of blocks.');
  if (blocks.length > LIMITS.blocks) return err(path, `has more than ${LIMITS.blocks} blocks.`);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const p = `${path}[${i}]`;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return err(p, 'is not a block.');
    if (typeof b.type !== 'string' || !b.type) return err(p + '.type', 'is missing.');
    if (BLOCK_TYPES.indexOf(b.type) === -1) {
      return err(p + '.type', `is not a block type we know. Try one of: ${BLOCK_TYPES.join(', ')}.`);
    }
    const sample = Object.prototype.hasOwnProperty.call(SAMPLES, b.type) ? SAMPLES[b.type] : null;
    if (sample) {
      const [key, text] = sample;
      const hit = [b].concat(Array.isArray(b.items) ? b.items : [])
        .findIndex((o) => o && typeof o[key] === 'string' && o[key].trim() === text);
      if (hit !== -1) {
        return err(hit ? `${p}.items[${hit - 1}]` : p,
          `still says “${text}” (the sample text). Type the real wording, or remove it.`);
      }
    }
    if (b.type === 'events' && Array.isArray(b.items)) {
      for (let k = 0; k < b.items.length; k++) {
        const bad = checkEvent(b.items[k], `${p}.items[${k}]`);
        if (bad) return bad;
      }
    }
    if (b.type === 'gallery' && Array.isArray(b.items)) {
      for (let k = 0; k < b.items.length; k++) {
        const v = b.items[k] && b.items[k].video;
        if (v !== undefined && v !== '' && !videoEmbed(v)) {
          return err(`${p}.items[${k}].video`, 'isn’t a YouTube, Facebook or Instagram link we can show. Paste the link from the video’s or post’s page, or clear the box.');
        }
        const f = b.items[k] && b.items[k].videoFile;
        if (f !== undefined && f !== '' && !safeVideoSrc(f)) {
          return err(`${p}.items[${k}].videoFile`, 'isn’t a video on this site. Use “Choose a video…” to add one, or clear it.');
        }
      }
    }
    if (b.type === 'announcement') {
      if (b.tone !== undefined && b.tone !== '' && b.tone !== 'notice' && b.tone !== 'urgent') {
        return err(p + '.tone', 'must be “notice” or “urgent”.');
      }
      const hasLabel = typeof b.linkLabel === 'string' && b.linkLabel.trim();
      const hasHref = typeof b.href === 'string' && b.href.trim();
      if (hasHref && !safeHref(b.href)) {
        return err(p + '.href', 'isn’t a link we can use. Paste a full https:// address, or a page like events.html.');
      }
      if (hasLabel && !hasHref) return err(p + '.href', 'is empty, so the button would go nowhere. Add the link, or clear the button wording.');
      if (hasHref && !hasLabel) return err(p + '.linkLabel', 'is empty, so the link would have no button. Type the button wording, or clear the link.');
      if (b.image !== undefined && b.image !== '' && (typeof b.image !== 'string' || !safeSrc(b.image))) {
        return err(p + '.image', 'isn’t a picture on this site. Use “Choose a photo…” to add one, or clear it.');
      }
      if (b.pdf !== undefined && b.pdf !== '' && (typeof b.pdf !== 'string' || !safePdf(b.pdf))) {
        return err(p + '.pdf', 'isn’t a PDF on this site. Use “Choose a PDF…” to add one, or clear it.');
      }
      if (b.pdfLabel !== undefined && b.pdfLabel !== '' && (typeof b.pdfLabel !== 'string' || b.pdfLabel.length > 120)) {
        return err(p + '.pdfLabel', 'must be short text (120 characters or fewer).');
      }
    }
    if (b.type === 'group' || b.type === 'split') {
      if (depth >= LIMITS.depth) return err(p, `is nested more than ${LIMITS.depth} levels deep.`);
      const inner = b.type === 'group' ? [['blocks', b.blocks]] : [['left', b.left], ['right', b.right]];
      for (const [key, list] of inner) {
        if (list === undefined) continue;
        const bad = checkBlocks(list, `${p}.${key}`, depth + 1);
        if (bad) return bad;
      }
    }
  }
  return null;
}

export function validateContent(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return err('content', 'must be an object.');
  if (!Array.isArray(doc.pages)) return err('pages', 'must be a list of pages.');
  if (!doc.pages.length) return err('pages', 'must have at least one page.');
  if (doc.pages.length > LIMITS.pages) return err('pages', `has more than ${LIMITS.pages} pages.`);

  let size;
  try { size = JSON.stringify(doc).length; } catch { return err('content', 'contains a value that cannot be saved.'); }
  if (size > LIMITS.bytes) return err('content', `is larger than ${Math.round(LIMITS.bytes / 1024)} KB.`);

  const seen = Object.create(null);
  for (let i = 0; i < doc.pages.length; i++) {
    const page = doc.pages[i];
    const p = `pages[${i}]`;
    if (!page || typeof page !== 'object' || Array.isArray(page)) return err(p, 'is not a page.');
    if (typeof page.slug !== 'string' || !SLUG.test(page.slug)) {
      return err(p + '.slug', 'must be lowercase letters, numbers and hyphens, starting with a letter.');
    }
    /* A duplicate slug is not a cosmetic problem: two pages render to the same
       filename and the second silently overwrites the first on save. */
    if (seen[page.slug]) return err(p + '.slug', `is already used by ${seen[page.slug]}.`);
    if (RESERVED_SLUGS.indexOf(page.slug) !== -1) return err(p + '.slug', `“${page.slug}” is used by the website itself. Pick another address.`);
    seen[page.slug] = p;

    if (page.hero !== undefined) {
      if (!page.hero || typeof page.hero !== 'object' || Array.isArray(page.hero)) return err(p + '.hero', 'is not valid.');
      if (typeof page.hero.title !== 'string' || !page.hero.title.trim()) {
        return err(p + '.hero.title', 'is required when a page has a hero.');
      }
    }

    const sections = page.sections;
    if (sections !== undefined) {
      if (!Array.isArray(sections)) return err(p + '.sections', 'must be a list.');
      if (sections.length > LIMITS.sections) return err(p + '.sections', `has more than ${LIMITS.sections} sections.`);
      for (let j = 0; j < sections.length; j++) {
        const s = sections[j];
        const sp = `${p}.sections[${j}]`;
        if (!s || typeof s !== 'object' || Array.isArray(s)) return err(sp, 'is not a section.');
        const bad = checkBlocks(s.blocks, sp + '.blocks', 0);
        if (bad) return bad;
      }
    }

    /* A page with a hero and no sections is fine (a landing stub). A page with
       neither renders as bare chrome, which is always a mistake. */
    if (page.hero === undefined && (!Array.isArray(sections) || !sections.length)) {
      return err(p, 'has no hero and no sections — there would be nothing on it.');
    }
  }

  /* The homepage is not optional. Without it the site has no index.html and
     every visitor to the bare domain gets a 404 — a mistake that is one dropped
     array entry away and impossible to notice in an editor that shows you the
     page you are currently editing. */
  if (!seen.index) return err('pages', 'must include the home page (slug "index").');

  /* One registration id = one event (it may be listed on two pages). Two listings sharing an id
     but naming different meeting links would hand registrants whichever was saved last. */
  const links = Object.create(null);
  for (const e of eventItems(doc)) {
    if (typeof e.id !== 'string' || !e.id || typeof e.meetingLink !== 'string' || !e.meetingLink.trim()) continue;
    const url = safeMeetingUrl(e.meetingLink);
    if (links[e.id] !== undefined && links[e.id] !== url) {
      return err('pages', `list the event “${e.title || e.id}” twice with two different meeting links. Use the same link in both places.`);
    }
    links[e.id] = url;
  }

  /* The same event entered twice as two SEPARATE registrations (two ids, one name) splits its
     sign-ups in two, and only one copy's Register button is open: what happened to the Holiday
     Brunch on 2026-10-20 (home page copy and Events page copy). List an event once, on the Events
     page, and link to it from anywhere else. */
  const regTitles = Object.create(null);
  for (const e of eventItems(doc)) {
    if (e.register !== true || typeof e.id !== 'string' || typeof e.title !== 'string') continue;
    const key = e.title.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!key) continue;
    if (regTitles[key] !== undefined && regTitles[key] !== e.id) {
      return err('pages', `list the event “${e.title.trim()}” twice, as two separate registrations, so its sign-ups would be split and one Register button wouldn’t work. Keep it once, on the Events page, and remove the other copy.`);
    }
    regTitles[key] = e.id;
  }

  const bad = checkStrings(doc, 'content', null);
  if (bad) return bad;
  const badText = checkTextKeys(doc.pages, 'pages');
  if (badText) return badText;

  return { ok: true, pages: doc.pages.length, bytes: size };
}

/* A fingerprint of the content an officer's editor started from. The admin sends it with a
   save; /api/save refuses (409) when the repo's current content no longer matches — i.e.
   someone else saved, or a developer pushed, since this editor loaded. Without it the save
   silently re-commits the officer's stale copy over the newer content (the branch-race check
   in ghCommitFiles can't see that: it builds on the fresh head, but with old file contents).
   Parsed-then-stringified, so whitespace/reformatting never counts as a change. */
export async function contentFingerprint(content, site) {
  const bytes = new TextEncoder().encode(JSON.stringify({ content, site }));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
