/* What each block type offers an officer, as data.
 *
 * The editor is GENERATED from this table rather than hand-written per block.
 * Fourteen hand-built forms would drift from the renderer the first time anyone
 * added a field, and the drift is invisible: the form simply stops offering
 * something the page can display, or offers something it ignores.
 *
 * `tools/test-admin.mjs` asserts every type in blocks.js BLOCK_TYPES appears
 * here, so adding a block to the renderer and forgetting the editor is a failing
 * test rather than a mystery.
 *
 * Field kinds: text · long · check · number · select · image · video · pdf · link · items
 * `items` fields describe a repeating row and carry their own sub-fields.
 */

export const SPACING = ['', 'var(--space-2)', 'var(--space-4)', 'var(--space-6)', 'var(--space-8)',
                        'var(--space-12)', 'var(--space-16)'];

const BUTTON_ITEM = [
  { key: 'label', kind: 'text', label: 'Button text' },
  { key: 'href', kind: 'link', label: 'Links to' },
  { key: 'variant', kind: 'select', label: 'Style', options: ['primary', 'outline', 'gold', 'onDark'] },
  { key: 'size', kind: 'select', label: 'Size', options: ['md', 'sm', 'lg'] },
  { key: 'fullWidth', kind: 'check', label: 'Full width' },
];

export const FIELDS = {
  announcement: [
    { key: 'tone', kind: 'select', label: 'How important', options: ['notice', 'urgent'],
      hint: '“notice” is a gold banner; “urgent” is red, for a cancellation or anything people must see.' },
    { key: 'title', kind: 'text', label: 'Headline', hint: 'Clear the headline and the message to take the banner off the website.' },
    { key: 'text', kind: 'long', label: 'Message' },
    { key: 'image', kind: 'image', label: 'Photo', hint: 'Optional. A flyer or picture to show with this announcement.' },
    { key: 'pdf', kind: 'pdf', label: 'PDF attachment', hint: 'Optional. A flyer, agenda, or form visitors can open as a PDF (under 10 MB).' },
    { key: 'pdfLabel', kind: 'text', label: 'PDF link text', hint: 'Optional. Defaults to “View PDF”.' },
    { key: 'linkLabel', kind: 'text', label: 'Button wording', hint: 'Optional. For example: Register on the Events page' },
    { key: 'href', kind: 'link', label: 'Button links to', hint: 'Optional. For example: events.html, or a full https:// address' },
    { key: 'kicker', kind: 'text', label: 'Small line above the headline', hint: 'Optional. Leave empty for “Announcement” (or “Urgent”).' },
  ],
  heading: [
    { key: 'kicker', kind: 'text', label: 'Eyebrow', hint: 'Small line above the title' },
    { key: 'title', kind: 'text', label: 'Title', required: true },
    { key: 'lede', kind: 'long', label: 'Intro line' },
    { key: 'align', kind: 'select', label: 'Alignment', options: ['center', 'left'] },
    { key: 'size', kind: 'select', label: 'Size', options: ['', 'sm'] },
    { key: 'onDark', kind: 'check', label: 'On a dark background' },
    { key: 'marginBottom', kind: 'select', label: 'Space below', options: SPACING },
  ],
  text: [
    { key: 'text', kind: 'long', label: 'Paragraph', required: true },
    { key: 'align', kind: 'select', label: 'Alignment', options: ['', 'center'] },
    { key: 'size', kind: 'select', label: 'Size', options: ['', 'md'] },
    { key: 'muted', kind: 'check', label: 'Muted colour' },
    { key: 'prose', kind: 'check', label: 'Narrow column' },
    { key: 'marginBottom', kind: 'select', label: 'Space below', options: SPACING },
  ],
  buttons: [
    { key: 'layout', kind: 'select', label: 'Arrangement', options: ['center', 'row', 'stack', 'plain'] },
    { key: 'marginTop', kind: 'select', label: 'Space above', options: SPACING },
    { key: 'items', kind: 'items', label: 'Buttons', fields: BUTTON_ITEM },
  ],
  cards: [
    { key: 'marker', kind: 'select', label: 'Marked with', options: ['icon', 'number'] },
    { key: 'columns', kind: 'number', label: 'Columns', min: 1, max: 6 },
    { key: 'items', kind: 'items', label: 'Cards', fields: [
      { key: 'title', kind: 'text', label: 'Card title' },
      { key: 'text', kind: 'long', label: 'Card text' },
      { key: 'icon', kind: 'image', label: 'Icon', hint: 'assets/icons/…' },
      { key: 'n', kind: 'text', label: 'Number', hint: 'Only for numbered cards' },
      { key: 'image', kind: 'image', label: 'Picture', hint: 'Optional, numbered cards only (for example a QR code)' },
      { key: 'imageAlt', kind: 'text', label: 'Picture description', hint: 'Read aloud for people who cannot see it' },
    ] },
  ],
  events: [
    { key: 'gap', kind: 'select', label: 'Space between', options: SPACING },
    { key: 'items', kind: 'items', label: 'Events', fields: [
      { key: 'month', kind: 'text', label: 'Month', hint: 'For example: Oct' },
      { key: 'day', kind: 'text', label: 'Day', hint: 'For example: 14' },
      { key: 'title', kind: 'text', label: 'Event name' },
      { key: 'badge', kind: 'text', label: 'Tag', hint: 'For example: Zoom, In Person' },
      { key: 'time', kind: 'text', label: 'Time' },
      { key: 'location', kind: 'text', label: 'Place' },
      { key: 'description', kind: 'long', label: 'Description' },
      { key: 'image', kind: 'image', label: 'Event picture', hint: 'Optional. The picture you use to advertise the event.' },
      { key: 'pdf', kind: 'pdf', label: 'PDF attachment', hint: 'Optional. A flyer, agenda, or form visitors can open as a PDF (under 10 MB).' },
      { key: 'pdfLabel', kind: 'text', label: 'PDF link text', hint: 'Optional. Defaults to “View PDF”.' },
      { key: 'href', kind: 'link', label: 'More details link', hint: 'Optional. Leave empty if there isn’t one.' },
      { key: 'register', kind: 'check', label: 'Let people register on the website',
        hint: 'Adds a “Register for this event” button. You’ll see who registered under Event sign-ups.' },
      { key: 'meetingLink', kind: 'text', label: 'Meeting link (Zoom, Google Meet or Teams)',
        hint: 'Only for Zoom/online events. Paste the whole link. People who register get it on their confirmation and under the event’s “View who’s going” button. Leave empty for an in-person event: then the website never mentions a meeting link.' },
      { key: 'meetingPublic', kind: 'check', label: 'Show the meeting link to everyone',
        hint: 'Puts a “Join the meeting” button on the event itself, for anyone visiting the site.' },
    ] },
  ],
  gallery: [
    { key: 'columns', kind: 'number', label: 'Columns', min: 1, max: 8 },
    { key: 'aspect', kind: 'select', label: 'Shape', options: ['4 / 3', '1 / 1', '3 / 2', '16 / 9'] },
    { key: 'items', kind: 'items', label: 'Photos', fields: [
      { key: 'src', kind: 'image', label: 'Photo' },
      { key: 'alt', kind: 'text', label: 'Description', hint: 'For screen readers and when the photo fails to load' },
      { key: 'caption', kind: 'text', label: 'Caption' },
      { key: 'video', kind: 'text', label: 'Video or Instagram link', hint: 'Optional. Paste a YouTube, Facebook or Instagram link (an Instagram photo post works too). Visitors see a button under the photo that opens it.' },
      { key: 'videoFile', kind: 'video', label: 'Video file', hint: 'Optional. A short clip (MP4 or MOV, under 20 MB) that plays right on the page; the photo above becomes its cover. For longer videos, post them on YouTube, Facebook or Instagram and paste the link instead.' },
    ] },
  ],
  image: [
    { key: 'src', kind: 'image', label: 'Photo', required: true },
    { key: 'alt', kind: 'text', label: 'Description' },
    { key: 'caption', kind: 'text', label: 'Caption' },
    { key: 'aspect', kind: 'select', label: 'Crop to', options: ['', '4 / 3', '1 / 1', '3 / 2', '16 / 9'] },
    { key: 'maxWidth', kind: 'text', label: 'Max width', hint: 'e.g. 720px' },
  ],
  list: [
    { key: 'icon', kind: 'image', label: 'Bullet icon', hint: 'assets/icons/…' },
    { key: 'items', kind: 'items', label: 'Points', simple: true, fields: [
      { key: '', kind: 'text', label: 'Point' },
    ] },
  ],
  officers: [
    { key: 'items', kind: 'items', label: 'Officers', fields: [
      { key: 'name', kind: 'text', label: 'Name' },
      { key: 'role', kind: 'text', label: 'Role' },
      { key: 'phone', kind: 'text', label: 'Phone' },
      { key: 'email', kind: 'text', label: 'Email' },
      { key: 'photo', kind: 'image', label: 'Photo', hint: 'Leave empty to show their initials' },
    ] },
  ],
  iconRows: [
    { key: 'layout', kind: 'select', label: 'Arrangement', options: ['stack', 'inline'] },
    { key: 'marginTop', kind: 'select', label: 'Space above', options: SPACING },
    { key: 'items', kind: 'items', label: 'Rows', fields: [
      { key: 'icon', kind: 'image', label: 'Icon' },
      { key: 'text', kind: 'text', label: 'Text', lines: true },
    ] },
  ],
  contactForm: [
    { key: 'heading', kind: 'text', label: 'Form heading' },
    { key: 'submitLabel', kind: 'text', label: 'Button text' },
    { key: 'note', kind: 'long', label: 'Small print' },
  ],
  group: [
    { key: 'gap', kind: 'select', label: 'Space between blocks', options: SPACING },
    { key: 'marginBottom', kind: 'select', label: 'Space below', options: SPACING },
  ],
  split: [
    { key: 'columns', kind: 'select', label: 'Column widths',
      options: ['1fr 1fr', '0.9fr 1.4fr', '1.2fr 1fr', '1fr 2fr', '2fr 1fr'] },
    { key: 'gap', kind: 'select', label: 'Space between', options: SPACING },
    { key: 'maxWidth', kind: 'text', label: 'Max width', hint: 'e.g. 1000px' },
  ],
};

/* The big banner at the top of each page. Not a block, so it has its own short list. */
export const HERO_FIELDS = [
  { key: 'kicker', kind: 'text', label: 'Small line above the title' },
  { key: 'title', kind: 'text', label: 'Page title', required: true },
  { key: 'subtitle', kind: 'long', label: 'Line under the title' },
  { key: 'image', kind: 'image', label: 'Background photo' },
  { key: 'actions', kind: 'items', label: 'Buttons', fields: BUTTON_ITEM },
];

/* Settings about LAYOUT rather than words. The editor tucks these under "More settings" so the
   first thing an officer sees when they open something is what it says, not how it's spaced. */
export const ADVANCED_KEYS = ['align', 'size', 'onDark', 'marginBottom', 'marginTop', 'muted', 'prose', 'layout',
  'columns', 'gap', 'aspect', 'maxWidth', 'marker', 'variant', 'fullWidth'];

/* What each block is CALLED in the editor, and a one-line description. Officers
   do not think in "iconRows" — and a label that reads like a developer's variable
   name is how a CMS ends up unused. */
export const BLOCK_LABELS = {
  announcement: ['Announcement',  'A banner for urgent news and current announcements'],
  heading:     ['Heading',        'A title with an optional eyebrow and intro line'],
  text:        ['Paragraph',      'A block of text'],
  buttons:     ['Buttons',        'One or more buttons or links'],
  cards:       ['Cards',          'A row of cards with an icon or a number'],
  events:      ['Events',         'Dated event cards'],
  gallery:     ['Photo grid',     'Several photos in a grid'],
  image:       ['Photo',          'A single photo'],
  list:        ['Bulleted list',  'Short points with an icon bullet'],
  officers:    ['Officers',       'Chapter officers with contact details'],
  iconRows:    ['Icon rows',      'Lines of text, each with an icon'],
  contactForm: ['Contact form',   'The form that sends the chapter a message'],
  group:       ['Group',          'Holds other blocks together'],
  split:       ['Two columns',    'Two columns, each holding its own blocks'],
};

/* A new block of each type, so "Add block" produces something that renders
   immediately rather than an empty shell the officer has to decode. */
export const BLOCK_DEFAULTS = {
  announcement: () => ({ type: 'announcement', tone: 'notice', title: 'New announcement', text: '' }),
  heading:     () => ({ type: 'heading', title: 'New heading' }),
  text:        () => ({ type: 'text', text: 'New paragraph.' }),
  buttons:     () => ({ type: 'buttons', layout: 'center', items: [{ label: 'Button', href: 'index.html', variant: 'primary' }] }),
  cards:       () => ({ type: 'cards', columns: 3, marker: 'icon', items: [{ title: 'Card', text: 'Card text.' }] }),
  events:      () => ({ type: 'events', items: [{ month: 'Jan', day: '1', title: 'New event' }] }),
  gallery:     () => ({ type: 'gallery', columns: 3, items: [] }),
  image:       () => ({ type: 'image', src: '', alt: '' }),
  list:        () => ({ type: 'list', icon: 'assets/icons/chevron-right.svg', items: ['First point'] }),
  officers:    () => ({ type: 'officers', items: [{ name: 'Name', role: 'Role' }] }),
  /* `lines`, not `text` — the renderer reads lines, and a default that wrote
     `text` produced a row that added cleanly and then rendered nothing at all. */
  iconRows:    () => ({ type: 'iconRows', layout: 'stack',
                        items: [{ icon: 'assets/icons/mail.svg', lines: [[{ text: 'Text' }]] }] }),
  contactForm: () => ({ type: 'contactForm', heading: 'Get in touch', submitLabel: 'Send' }),
  group:       () => ({ type: 'group', blocks: [] }),
  split:       () => ({ type: 'split', columns: '1fr 1fr', left: [], right: [] }),
};

/* iconRows stores `lines` (a list of lists of spans) because a row can hold a
   bold run and a link. That is more structure than an officer should ever have to
   see, so the editor offers a single text box and converts. Round-trips cleanly
   for anything the editor itself produced; a row hand-authored with links keeps
   its structure and is shown read-only. */
export function linesToText(lines) {
  if (!Array.isArray(lines)) return '';
  return lines.map((line) => (Array.isArray(line) ? line.map((s) => (s && s.text) || '').join('') : '')).join('\n');
}
export function textToLines(text) {
  return String(text || '').split('\n').map((line) => [{ text: line }]).filter((l) => l[0].text !== '');
}
export function isSimpleLines(lines) {
  return Array.isArray(lines) && lines.every((line) =>
    Array.isArray(line) && line.every((s) => s && typeof s.text === 'string' && !s.href && !s.strong));
}
