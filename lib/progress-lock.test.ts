import { beforeEach, describe, expect, it, vi } from "vitest";

import { lockButtonState, lockStatusLine } from "./progress-lock-ui";
import { addDaysISO as addDays, isTaskFrozen } from "./progress-lock-scope";

// ---------------------------------------------------------------------------------------------------------------------------------
// The button on the schedule board
// ---------------------------------------------------------------------------------------------------------------------------------
describe("lockButtonState: when the lock button reads 'Kilidi Aç'", () => {
  const today = "2026-10-20";

  it("a lock made TODAY flips the button even on the current week (this was the bug: the lock saved, the button stayed 'Kilitle')", () => {
    // current week: today and the days ahead are in view, so the window does NOT lie before the lock day
    const s = lockButtonState({ lockedThroughDate: today, today, weekEnd: "2026-10-26" });
    expect(s.weekFrozen).toBe(false);
    expect(s.lockedToday).toBe(true);
    expect(s.showUnlock).toBe(true);
  });

  it("a past week that is entirely before the lock day is frozen and offers the unlock (as before)", () => {
    const s = lockButtonState({ lockedThroughDate: today, today, weekEnd: "2026-10-12" });
    expect(s).toEqual({ weekFrozen: true, partial: false, lockedToday: true, showUnlock: true });
    const older = lockButtonState({ lockedThroughDate: "2026-10-15", today, weekEnd: "2026-10-12" });
    expect(older).toEqual({ weekFrozen: true, partial: false, lockedToday: false, showUnlock: true });
  });

  it("never locked, or locked on an earlier day and viewing a window that reaches the lock day: the button offers to lock", () => {
    expect(lockButtonState({ lockedThroughDate: null, today, weekEnd: "2026-10-26" }).showUnlock).toBe(false);
    expect(lockButtonState({ lockedThroughDate: "2026-10-13", today, weekEnd: "2026-10-26" }).showUnlock).toBe(false);
  });

  it("the window that ENDS on the lock day is not frozen (the lock day belongs to the open cycle)", () => {
    expect(lockButtonState({ lockedThroughDate: "2026-10-18", today, weekEnd: "2026-10-18" }).weekFrozen).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The actions
// ---------------------------------------------------------------------------------------------------------------------------------
const COACH = "coach1";
const STUDENT = "22222222-2222-4222-8222-222222222222";
const TODAY = new Date().toISOString().slice(0, 10);
const DAYS_AGO = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

type Row = Record<string, unknown>;
const db: {
  roster: string[];
  locks: Row[];
  firstSession: Row | null;
  resolved: Row[]; // what the finalize UPDATE returns
  insertError: unknown;
  resolveError: unknown;
  undoError: unknown;
  deleteMatches: boolean;
  rpcFailures: Map<string, number>; // key -> how many times it still fails
  rpcCalls: string[];
  deletes: string[];
  inFlight: number;
  maxInFlight: number;
  inserted: Row[]; // payloads of progress_locks inserts
  finalizeRanges: { from?: unknown; to?: unknown }[]; // gte/lte of the "pending -> not_done" update
} = {
  roster: [],
  locks: [],
  firstSession: null,
  resolved: [],
  insertError: null,
  resolveError: null,
  undoError: null,
  deleteMatches: true,
  rpcFailures: new Map(),
  rpcCalls: [],
  deletes: [],
  inFlight: 0,
  maxInFlight: 0,
  inserted: [],
  finalizeRanges: [],
};

function builder(table: string) {
  let op: "select" | "insert" | "update" | "delete" = "select";
  const filters: [string, unknown][] = [];
  const b: Record<string, unknown> = {};
  b.select = () => b;
  b.insert = (payload: Row) => ((op = "insert"), db.inserted.push(payload), b);
  b.update = () => ((op = "update"), b);
  b.delete = () => ((op = "delete"), b);
  for (const m of ["eq", "gte", "lte", "order", "limit"]) b[m] = (col: string, val: unknown) => (filters.push([`${m}:${col}`, val]), b);
  const result = () => {
    if (table === "coach_students") return { data: db.roster.includes(String(filters.find(([k]) => k === "eq:student_id")?.[1])) ? { student_id: STUDENT } : null, error: null };
    if (table === "coaching_sessions") return { data: db.firstSession, error: null };
    if (table === "progress_locks") {
      if (op === "insert") {
        if (db.insertError) return { data: null, error: db.insertError };
        const stamped = (db.inserted[db.inserted.length - 1] as { locked_at?: string } | undefined)?.locked_at;
        const row = { id: `lock-${db.locks.length + 1}`, locked_at: stamped ?? new Date().toISOString() };
        db.locks.unshift(row);
        return { data: row, error: null };
      }
      if (op === "delete") {
        const id = String(filters.find(([k]) => k === "eq:id")?.[1]);
        if (db.undoError) return { data: null, error: db.undoError };
        if (!db.deleteMatches) return { data: [], error: null };
        db.deletes.push(id);
        db.locks = db.locks.filter((l) => l.id !== id);
        return { data: [{ id }], error: null };
      }
      return { data: db.locks[0] ?? null, error: null };
    }
    if (table === "student_tasks" && op === "update") {
      db.finalizeRanges.push({ from: filters.find(([k]) => k === "gte:task_date")?.[1], to: filters.find(([k]) => k === "lte:task_date")?.[1] });
    }
    if (table === "student_tasks" && op === "update") return db.resolveError ? { data: null, error: db.resolveError } : { data: db.resolved, error: null };
    return { data: null, error: null };
  };
  b.single = async () => result();
  b.maybeSingle = async () => result();
  b.then = (resolve: (v: unknown) => unknown) => resolve(result());
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: COACH } } }) },
    from: (t: string) => builder(t),
    rpc: async (_fn: string, args: { p_course_id: string; p_topic_id: string }) => {
      const key = `${args.p_course_id}::${args.p_topic_id}`;
      db.rpcCalls.push(key);
      db.inFlight += 1;
      db.maxInFlight = Math.max(db.maxInFlight, db.inFlight);
      await Promise.resolve();
      db.inFlight -= 1;
      const left = db.rpcFailures.get(key) ?? 0;
      if (left > 0) {
        db.rpcFailures.set(key, left - 1);
        return { error: { code: "57014", message: "canceling statement due to statement timeout" } };
      }
      return { error: null };
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/impersonation", () => ({ assertNotImpersonating: async () => {}, getViewContext: async () => null }));
vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));

import { lockCurrentCycle, unlockLatestCycle } from "@/app/coach/actions";

beforeEach(() => {
  db.roster = [STUDENT];
  db.locks = [];
  db.firstSession = { scheduled_at: `${DAYS_AGO(20)}T10:00:00Z` };
  db.resolved = [];
  db.insertError = null;
  db.resolveError = null;
  db.undoError = null;
  db.deleteMatches = true;
  db.rpcFailures = new Map();
  db.rpcCalls = [];
  db.deletes = [];
  db.inFlight = 0;
  db.maxInFlight = 0;
  db.inserted = [];
  db.finalizeRanges = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("lockCurrentCycle", () => {
  it("locks and answers with the new state (today), so the board needs no second read", async () => {
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: true, lockedThroughDate: TODAY });
    expect(db.locks).toHaveLength(1);
  });

  it("every refusal comes back as a message the coach can read, never a throw", async () => {
    db.locks = [{ id: "l0", locked_at: `${TODAY}T07:00:00Z` }];
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: false, error: "Program bugün zaten kilitlendi." });

    db.locks = [];
    db.firstSession = null;
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: false, error: "İlk görüşme tamamlanmadan program kilitlenemez." });

    db.roster = [];
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: false, error: "Bu öğrenci sana atanmamış." });

    expect(await lockCurrentCycle("not-a-uuid")).toMatchObject({ ok: false });
    expect(db.locks).toEqual([]);
  });

  it("a failed lock write is reported (generic, with the cause logged), and nothing is left behind", async () => {
    db.insertError = { code: "42501", message: "permission denied for table progress_locks" };
    const r = await lockCurrentCycle(STUDENT);
    expect(r.ok).toBe(false);
    expect(db.locks).toEqual([]);
  });

  it("when finalizing the pending tasks fails, the lock is undone: no frozen cycle with tasks left in limbo", async () => {
    db.resolveError = { code: "57014", message: "canceling statement due to statement timeout" };
    const r = await lockCurrentCycle(STUDENT);
    expect(r.ok).toBe(false);
    expect(db.deletes).toHaveLength(1);
    expect(db.locks).toEqual([]);
  });

  it("if even the undo fails, the coach is told exactly what to do", async () => {
    db.resolveError = { code: "57014", message: "timeout" };
    db.undoError = { code: "XX000", message: "boom" };
    const r = await lockCurrentCycle(STUDENT);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("Kilidi Aç");
  });

  it("the topic resyncs run in parallel batches, not one after another", async () => {
    db.resolved = Array.from({ length: 20 }, (_, i) => ({ course_id: "tyt-matematik", topic_id: `t${i}` }));
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: true, lockedThroughDate: TODAY });
    expect(db.rpcCalls).toHaveLength(20);
    expect(db.maxInFlight).toBeGreaterThan(1);
    expect(db.maxInFlight).toBeLessThanOrEqual(6);
  });

  it("a resync that fails once is retried; one that keeps failing does NOT undo the lock, it is reported as a warning", async () => {
    db.resolved = [
      { course_id: "tyt-matematik", topic_id: "a" },
      { course_id: "tyt-matematik", topic_id: "b" },
    ];
    db.rpcFailures.set("tyt-matematik::a", 1); // recovers on the retry
    db.rpcFailures.set("tyt-matematik::b", 5); // never recovers
    const r = await lockCurrentCycle(STUDENT);
    expect(r).toMatchObject({ ok: true, lockedThroughDate: TODAY });
    expect((r as { warning?: string }).warning).toContain("1 konunun");
    expect(db.locks).toHaveLength(1); // the lock stands
    expect(db.rpcCalls.filter((k) => k === "tyt-matematik::a")).toHaveLength(2);
  });

  it("a task with no course does not trigger a resync", async () => {
    db.resolved = [{ course_id: null, topic_id: null }];
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: true, lockedThroughDate: TODAY });
    expect(db.rpcCalls).toEqual([]);
  });
});

describe("unlockLatestCycle", () => {
  it("removes the latest lock and answers with what is locked now", async () => {
    db.locks = [
      { id: "l2", locked_at: `${TODAY}T08:00:00Z` },
      { id: "l1", locked_at: `${DAYS_AGO(14)}T08:00:00Z` },
    ];
    expect(await unlockLatestCycle(STUDENT)).toEqual({ ok: true, lockedThroughDate: DAYS_AGO(14) });
    expect(db.deletes).toEqual(["l2"]);
  });

  it("with no lock at all it is simply 'not locked'", async () => {
    expect(await unlockLatestCycle(STUDENT)).toEqual({ ok: true, lockedThroughDate: null });
  });

  it("a delete the database silently filtered out is an error, not a success", async () => {
    db.locks = [{ id: "l1", locked_at: `${TODAY}T08:00:00Z` }];
    db.deleteMatches = false;
    const r = await unlockLatestCycle(STUDENT);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("kaldırılamadı");
  });

  it("a student off the roster, or a database error, comes back as a message", async () => {
    db.roster = [];
    expect(await unlockLatestCycle(STUDENT)).toEqual({ ok: false, error: "Bu öğrenci sana atanmamış." });
    db.roster = [STUDENT];
    db.locks = [{ id: "l1", locked_at: `${TODAY}T08:00:00Z` }];
    db.undoError = { code: "42501", message: "denied" };
    expect((await unlockLatestCycle(STUDENT)).ok).toBe(false);
  });
});

describe("the board's handler never fails silently", () => {
  it("reads the result (toast on failure), derives the button from lockButtonState, and catches a thrown call", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/coach/students/[id]/schedule/schedule-board.tsx", "utf8");
    expect(src).toContain("lockButtonState(");
    expect(src).toMatch(/if \(!result\.ok\) \{\s*[^}]*toast\.error\(result\.error\)/);
    expect(src).toMatch(/catch \(e\) \{\s*toast\.error\(friendlyError\(e, next/);
    // the old rule (a window entirely before the lock day) is no longer what decides the button
    expect(src).not.toMatch(/const weekLocked = lockedThroughDate !== null/);
    expect(src).toContain("showUnlock ?");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The lock follows the week on screen
// ---------------------------------------------------------------------------------------------------------------------------------
const PLUS = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe("lockCurrentCycle(studentId, throughDate): the lock reaches the viewed week and the weeks before it, never later", () => {
  it("locking an older week freezes THAT week and what is before it -- the lock day is the day after it, not today", async () => {
    const weekEnd = DAYS_AGO(10);
    const boundary = PLUS(-9);
    const r = await lockCurrentCycle(STUDENT, weekEnd);
    expect(r).toEqual({ ok: true, lockedThroughDate: boundary });
    expect(db.inserted[0]).toMatchObject({ student_id: STUDENT, locked_at: `${boundary}T00:00:00.000Z` });
    // the days after the viewed week up to today stay OPEN (their dates are not before the lock day)
    expect(db.locks[0].locked_at).toBe(`${boundary}T00:00:00.000Z`);
    expect(boundary < TODAY).toBe(true);
  });

  it("only the pending tasks BEFORE that lock day are finalized as not done: the range ends the day before the boundary, not yesterday", async () => {
    const weekEnd = DAYS_AGO(10);
    await lockCurrentCycle(STUDENT, weekEnd);
    expect(db.finalizeRanges[0].to).toBe(weekEnd);
    expect(String(db.finalizeRanges[0].to) < DAYS_AGO(1)).toBe(true);
  });

  it("the first lock's cycle starts 7 days before its boundary (always before it, as the database requires)", async () => {
    await lockCurrentCycle(STUDENT, DAYS_AGO(10));
    const { period_start, locked_at } = db.inserted[0] as { period_start: string; locked_at: string };
    expect(period_start).toBe(PLUS(-16));
    expect(period_start < locked_at.slice(0, 10)).toBe(true);
  });

  it("locking from the current week (or any window reaching today) freezes everything before today and not a day more", async () => {
    for (const weekEnd of [PLUS(3), TODAY, DAYS_AGO(1), PLUS(40)]) {
      db.locks = [];
      db.inserted = [];
      const r = await lockCurrentCycle(STUDENT, weekEnd);
      expect(r, weekEnd).toEqual({ ok: true, lockedThroughDate: TODAY });
      expect(db.inserted[0], weekEnd).not.toHaveProperty("locked_at"); // stamped "now" by the database
    }
  });

  it("no throughDate = as before: everything before today", async () => {
    expect(await lockCurrentCycle(STUDENT)).toEqual({ ok: true, lockedThroughDate: TODAY });
  });

  it("a lock NEVER reaches a later day than today, however far ahead the viewed week is", async () => {
    for (const weekEnd of [PLUS(7), PLUS(30), PLUS(400)]) {
      db.locks = [];
      const r = await lockCurrentCycle(STUDENT, weekEnd);
      expect(r.ok && r.lockedThroughDate !== null && r.lockedThroughDate <= TODAY, weekEnd).toBe(true);
    }
  });

  it("with an earlier lock, the new cycle starts at that lock's day", async () => {
    db.locks = [{ id: "old", locked_at: `${DAYS_AGO(30)}T08:00:00Z` }];
    const r = await lockCurrentCycle(STUDENT, DAYS_AGO(10));
    expect(r).toEqual({ ok: true, lockedThroughDate: PLUS(-9) });
    expect((db.inserted[0] as { period_start: string }).period_start).toBe(DAYS_AGO(30));
  });

  it("a week that is already frozen cannot be locked again (it would not move the boundary)", async () => {
    db.locks = [{ id: "old", locked_at: `${DAYS_AGO(5)}T08:00:00Z` }];
    const r = await lockCurrentCycle(STUDENT, DAYS_AGO(10));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("zaten kilitli");
    expect(db.inserted).toEqual([]);
  });

  it("today twice is still refused with the old message", async () => {
    db.locks = [{ id: "l0", locked_at: `${TODAY}T07:00:00Z` }];
    expect(await lockCurrentCycle(STUDENT, PLUS(3))).toEqual({ ok: false, error: "Program bugün zaten kilitlendi." });
  });

  it("a malformed date is refused and nothing is written", async () => {
    const r = await lockCurrentCycle(STUDENT, "yarın");
    expect(r.ok).toBe(false);
    expect(db.inserted).toEqual([]);
  });

  it("the board asks for the lock through the LAST DAY OF THE WEEK ON SCREEN", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/coach/students/[id]/schedule/schedule-board.tsx", "utf8");
    expect(src).toContain("lockCurrentCycle(studentId, weekDays[6].date)");
    expect(src).toContain("lockScopeEnd(weekDays[6].date, today)");
    expect(src).toContain("Sonraki günler ve haftalar açık kalır");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The board says what is true about the week ON SCREEN
// ---------------------------------------------------------------------------------------------------------------------------------
describe("lockButtonState with the window start: a lock is never shown on a window it does not touch", () => {
  const today = "2026-11-25"; // a Wednesday; the weeks are Mon-Sun
  const win = (weekStart: string, weekEnd: string) => ({ weekStart, weekEnd });
  const THIS_WEEK = win("2026-11-23", "2026-11-29");
  const NEXT_WEEK = win("2026-11-30", "2026-12-06");
  const IN_TWO_MONTHS = win("2027-01-25", "2027-01-31");
  const LAST_WEEK = win("2026-11-16", "2026-11-22");

  it("a lock made today: the current week shows it (partial), the weeks AFTER it show nothing -- no banner, no Kilidi Aç", () => {
    const cur = lockButtonState({ lockedThroughDate: today, today, ...THIS_WEEK });
    expect(cur).toEqual({ weekFrozen: false, partial: true, lockedToday: true, showUnlock: true });
    for (const w of [NEXT_WEEK, IN_TWO_MONTHS]) {
      const s = lockButtonState({ lockedThroughDate: today, today, ...w });
      expect(s.weekFrozen).toBe(false);
      expect(s.partial).toBe(false);
      expect(s.showUnlock).toBe(false);
    }
    expect(lockButtonState({ lockedThroughDate: today, today, ...LAST_WEEK })).toMatchObject({ weekFrozen: true, partial: false, showUnlock: true });
  });

  it("a lock of an older week: that week and the ones before are frozen; the week right after it, the current week and later ones are plain open", () => {
    const boundary = "2026-11-16"; // locked through last week's... Sunday 15th
    expect(lockButtonState({ lockedThroughDate: boundary, today, ...win("2026-11-09", "2026-11-15") }).weekFrozen).toBe(true);
    for (const w of [LAST_WEEK, THIS_WEEK, NEXT_WEEK]) {
      const s = lockButtonState({ lockedThroughDate: boundary, today, ...w });
      expect(s, w.weekStart).toMatchObject({ weekFrozen: false, partial: false, lockedToday: false, showUnlock: false });
    }
  });

  it("a lock day in the middle of a week: that week is partial (earlier days locked), none of the later ones show anything", () => {
    const boundary = "2026-11-18"; // a Wednesday
    expect(lockButtonState({ lockedThroughDate: boundary, today, ...LAST_WEEK })).toMatchObject({ weekFrozen: false, partial: true, showUnlock: true });
    expect(lockButtonState({ lockedThroughDate: boundary, today, ...THIS_WEEK })).toMatchObject({ partial: false, showUnlock: false });
  });

  it("a lock made today on a Monday: the window that begins today still offers the undo", () => {
    expect(lockButtonState({ lockedThroughDate: "2026-11-23", today: "2026-11-23", ...THIS_WEEK })).toMatchObject({ partial: true, showUnlock: true });
  });

  it("never locked: nothing anywhere", () => {
    for (const w of [LAST_WEEK, THIS_WEEK, NEXT_WEEK]) expect(lockButtonState({ lockedThroughDate: null, today, ...w })).toEqual({ weekFrozen: false, partial: false, lockedToday: false, showUnlock: false });
  });

  it("the board passes the window start and shows the banner only for a window the lock touches", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/coach/students/[id]/schedule/schedule-board.tsx", "utf8");
    expect(src).toContain("weekStart: weekDays[0].date");
    expect(src).toContain("{lockInsideWeek && (");
    expect(src).not.toContain("!weekLocked && lockedToday");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Switching to another week after a lock (the board moves one day at a time, or jumps to any date)
// ---------------------------------------------------------------------------------------------------------------------------------
describe("after a lock, no window the coach switches to afterwards shows as locked unless it really has locked days", () => {
  // the board's rolling window: 7 days starting at any date
  const windowAt = (start: string) => ({ weekStart: start, weekEnd: addDays(start, 6) });

  it("lock the window on screen, then step forward a day at a time: every later window is plain open (no banner, no Kilidi Aç)", async () => {
    // the coach is on the window that starts today and presses "Programı Kilitle"
    const result = await lockCurrentCycle(STUDENT, addDays(TODAY, 6));
    expect(result.ok).toBe(true);
    const lockDay = (result as { lockedThroughDate: string }).lockedThroughDate;
    expect(lockDay).toBe(TODAY);

    for (let i = 1; i <= 60; i++) {
      const w = windowAt(addDays(TODAY, i)); // "Bir gün ileri" i times
      const s = lockButtonState({ lockedThroughDate: lockDay, today: TODAY, ...w });
      expect(s, "window starting today+" + i).toEqual({ weekFrozen: false, partial: false, lockedToday: true, showUnlock: false });
      for (let d = 0; d < 7; d++) expect(isTaskFrozen(addDays(w.weekStart, d), lockDay)).toBe(false);
    }
  });

  it("the same when the lock was made on a past window: stepping on to the following windows (up to today and beyond) never shows a lock", async () => {
    const result = await lockCurrentCycle(STUDENT, DAYS_AGO(10));
    const lockDay = (result as { lockedThroughDate: string }).lockedThroughDate;
    expect(lockDay).toBe(PLUS(-9));
    for (let i = -9; i <= 60; i++) {
      const w = windowAt(PLUS(i));
      expect(lockButtonState({ lockedThroughDate: lockDay, today: TODAY, ...w }), "window starting " + PLUS(i)).toMatchObject({ weekFrozen: false, partial: false, showUnlock: false });
    }
  });

  it("walking back the other way, a window is frozen exactly when it ends before the lock day, partial exactly when the lock day falls inside it", () => {
    const lockDay = TODAY;
    for (let i = -40; i <= 40; i++) {
      const start = PLUS(i);
      const w = windowAt(start);
      const s = lockButtonState({ lockedThroughDate: lockDay, today: TODAY, ...w });
      const frozenDays = Array.from({ length: 7 }, (_, d) => isTaskFrozen(addDays(start, d), lockDay));
      expect(s.weekFrozen, start).toBe(frozenDays.every(Boolean));
      expect(s.weekFrozen || s.partial, start).toBe(frozenDays.some(Boolean) || (start <= TODAY && TODAY <= w.weekEnd));
    }
  });

  it("the board always names where the lock stands; a lock day LATER than today is flagged, never presented as normal", () => {
    expect(lockStatusLine(null, TODAY)).toBeNull();
    expect(lockStatusLine(TODAY, TODAY)).toEqual({ text: expect.stringContaining("önceki günler kilitli"), anomaly: false });
    const bad = lockStatusLine(PLUS(3), TODAY);
    expect(bad?.anomaly).toBe(true);
    expect(bad?.text).toContain("bugünden ileride");
  });

  it("the board renders that line next to the lock button", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/coach/students/[id]/schedule/schedule-board.tsx", "utf8");
    expect(src).toContain("lockStatusLine(lockedThroughDate, today)");
    expect(src).toContain('data-testid="lock-status"');
  });

  it("the student side freezes by the very same comparison (a task is locked only when its own date is before the lock day)", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["app/student/page.tsx", "app/student/actions.ts"]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).toContain("t.task_date < lockedThroughDate");
    }
    expect(readFileSync("app/student/actions.ts", "utf8")).toContain("weekEndV < lockedThroughDate");
  });
});
