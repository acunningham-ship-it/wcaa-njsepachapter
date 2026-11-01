/* POST /api/mailing-list/clear  { confirm: "DELETE" } — ADMIN. Empties the chapter email list.

   ⛔ THE ONLY ACTION ON THIS SCREEN THAT CANNOT BE UNDONE. Sending an announcement cannot be
   recalled, but it does not destroy anything; this does. So it asks for the session (like every
   other email-list endpoint) AND for the word DELETE in the body. A stale tab, a retried request,
   or a stray fetch from a console therefore cannot empty the address book by accident — there is
   no way to reach the DELETE statement without spelling it out.

   ⛔ IT DOES NOT TOUCH EVENT SIGN-UPS. `rsvps` is who is coming on a particular Thursday, with a
   seat count and maybe a phone number; the chapter list is who the chapter can reach at all
   (migration 0006 explains why they are separate). An officer tidying the mailing list must not
   cancel registrations, so rows here are the only thing removed.

   `list_sends` is deliberately left alone too: it is the record of announcements the chapter has
   already sent, and deleting the addresses does not un-send them. The panel says so on the card. */
import { json, requireSession } from '../_lib.js';
import { readBody } from '../_input.js';

const CONFIRM = 'DELETE';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405, { Allow: 'POST' });

  const session = await requireSession(context);
  if (!session) return json({ ok: false, error: 'Please sign in.' }, 401);
  if (!env.DB) return json({ ok: false, error: 'The database isn’t configured.' }, 500);

  const body = await readBody(request);
  if (!body || String(body.confirm ?? '').trim().toUpperCase() !== CONFIRM) {
    return json({ ok: false, error: 'To delete everyone, the request has to confirm with the word DELETE.' }, 400);
  }

  let before;
  try {
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM mailing_list').first();
    before = c ? Number(c.n) : 0;
    if (before) await env.DB.prepare('DELETE FROM mailing_list').run();
  } catch {
    /* Migration 0006 isn't applied: there is no list to empty. Report it the way the list and
       backfill endpoints do, so the panel can offer its one-time setup instead of an error. */
    return json({ ok: false, needsSchema: true,
      error: 'The email list isn’t set up in the database yet, so there is nobody to delete.' }, 409);
  }

  /* `removed` is the count taken BEFORE the delete, so the officer is told how many people left
     the list even though the table is empty afterwards. Pressing again is harmless: 0 removed. */
  return json({ ok: true, removed: before });
}
