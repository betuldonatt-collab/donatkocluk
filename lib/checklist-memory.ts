// What the Check List remembers about a coach's cards, kept in public.coach_alert_dismissals (migration 0142; one row per coach, student and
// "title"). That table was made for something else and is reused here as it is -- the title says what the row means:
//
//   "checklist:hidden"            the coach hid this student from her Check List for good (a test account, say). Until she brings them back.
//   "checklist:done:2026-10-26"   she marked this student's card "Bugün halloldu" on that day. Only that day: tomorrow the card is back if the
//                                 problem is still there.

export const HIDDEN_KEY = "checklist:hidden";

export function doneKey(today: string): string {
  return `checklist:done:${today}`;
}
