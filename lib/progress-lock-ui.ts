// What the coach's lock button and banner show for the week on screen.
//
// A lock freezes everything BEFORE the lock day (the lock day itself belongs to the new, open cycle -- lib/completion.ts). What the board shows
// must be about THE WINDOW ON SCREEN, never about the lock in general: the banner "Program bugüne kadar kilitlendi" used to appear on every
// window whenever the latest lock was made today -- on the weeks after it too, where nothing is locked -- so the next weeks LOOKED locked.
//
// A window is in one of three states against the lock day (`lockedThroughDate`, null = never locked):
//   frozen  -- it ends before the lock day: every day of it is locked
//   partial -- the lock day falls inside it: the days before it are locked, the lock day and later ones are open
//   open    -- it starts on or after the lock day (and every future window): nothing in it is locked; no banner, the button offers to lock
// `today`: the board's today (UTC date, like the server's). `weekStart` / `weekEnd`: first and last day of the displayed window.
export type LockButtonState = {
  // The displayed window is entirely frozen (shows the banner).
  weekFrozen: boolean;
  // The lock day falls inside the displayed window: its earlier days are frozen, the rest is open (shows the partial banner).
  partial: boolean;
  // The latest lock was made today (so it can be undone from the window that holds today).
  lockedToday: boolean;
  // The button offers "Kilidi Aç" (undo the latest lock) instead of "Programı Kilitle / Değerlendir".
  showUnlock: boolean;
};

export function lockButtonState(input: { lockedThroughDate: string | null; today: string; weekStart?: string; weekEnd: string }): LockButtonState {
  const { lockedThroughDate, today, weekStart, weekEnd } = input;
  const weekFrozen = lockedThroughDate !== null && weekEnd < lockedThroughDate;
  const lockedToday = lockedThroughDate !== null && lockedThroughDate === today;
  // Without a window start (older callers) a lock made today is treated as touching the window, as before.
  const partial =
    lockedThroughDate !== null &&
    !weekFrozen &&
    (weekStart === undefined
      ? lockedToday
      : (weekStart < lockedThroughDate && lockedThroughDate <= weekEnd) || (lockedToday && weekStart <= today && today <= weekEnd));
  return { weekFrozen, partial, lockedToday, showUnlock: weekFrozen || partial };
}

// The one line the board always shows next to the lock button, whichever week is on screen: WHERE the lock stands, so a coach (and a screenshot
// of the board) can tell at a glance what the program is locked through. A lock day LATER than today can only come from a bad row (the app never
// writes one) -- it is flagged so it can be undone instead of silently freezing the weeks ahead.
export type LockStatusLine = { text: string; anomaly: boolean } | null;

export function lockStatusLine(lockedThroughDate: string | null, today: string): LockStatusLine {
  if (lockedThroughDate === null) return null;
  const label = lockedThroughDate.split("-").reverse().join(".");
  if (lockedThroughDate > today) return { text: `Kilit tarihi bugünden ileride (${label}) -- “Kilidi Aç” ile kaldır`, anomaly: true };
  return { text: `${label} tarihinden önceki günler kilitli`, anomaly: false };
}
