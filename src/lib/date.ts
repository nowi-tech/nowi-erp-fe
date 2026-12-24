/**
 * Local-calendar date helpers.
 *
 * Prefer these over `new Date().toISOString().slice(0, 10)`, which formats in
 * UTC and so reports the wrong day near midnight for non-UTC users. Several
 * screens hand-rolled this; new code should import from here.
 */

/** A Date → "YYYY-MM-DD" using its LOCAL calendar parts (not UTC). */
export function localISO(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Today as "YYYY-MM-DD" in the local calendar. */
export function todayISO(): string {
  return localISO(new Date());
}

/** "17 Jun 2026" from an ISO timestamp; "—" when missing. */
export function fullDayLabel(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}

/** "26 Nov, 6:07 pm" from an ISO timestamp. */
export function dayTimeLabel(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** "05 Nov" from a YYYY-MM-DD day key, read as a local date. */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

/** "5 min ago" style relative label for the last sync. */
export function relativeTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const secs = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (secs < 60) return 'just now';
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

/** Absolute clock label for the last sync, e.g. "3 Jul, 3:39 AM". Anchors exactly
 *  "as of when" the data is (relativeTime alone gets vague past ~a day). Users are
 *  in India, so this must read in IST no matter the viewer's browser timezone. */
export function absTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Pin to IST so a viewer whose browser is on another timezone still reads the
  // Indian clock. Date part mirrors dayLabel()'s en-GB "03 Jul"; en-US time gives
  // the "3:39 AM" (uppercase meridiem) form.
  const date = d.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
  const time = d.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${date}, ${time}`;
}
