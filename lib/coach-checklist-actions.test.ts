import { beforeEach, describe, expect, it, vi } from "vitest";

// setChecklistMark (app/coach/checklist/actions.ts): the Check List's Gizle / Bugün halloldu buttons and their undo.
const COACH = "coach1";
const STUDENT = "22222222-2222-4222-8222-222222222222";
const TODAY = new Date().toISOString().slice(0, 10);

type Row = Record<string, unknown>;
const db: {
  roster: string[];
  upserts: Row[];
  deletes: Row[];
  upsertError: unknown;
  deleteError: unknown;
  rosterError: unknown;
  user: { id: string } | null;
  impersonating: boolean;
} = { roster: [], upserts: [], deletes: [], upsertError: null, deleteError: null, rosterError: null, user: { id: COACH }, impersonating: false };

function builder(table: string) {
  let op: "select" | "delete" = "select";
  const filters: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  b.select = () => b;
  b.delete = () => ((op = "delete"), b);
  b.eq = (col: string, val: unknown) => ((filters[col] = val), b);
  b.like = (col: string, val: unknown) => ((filters[`like:${col}`] = val), b);
  b.lt = (col: string, val: unknown) => ((filters[`lt:${col}`] = val), b);
  b.maybeSingle = async () => {
    if (table !== "coach_students") return { data: null, error: null };
    return db.rosterError
      ? { data: null, error: db.rosterError }
      : { data: db.roster.includes(String(filters.student_id)) && filters.coach_id === COACH ? { student_id: filters.student_id } : null, error: null };
  };
  b.upsert = async (row: Row) => {
    db.upserts.push(row);
    return { error: db.upsertError };
  };
  b.then = (resolve: (v: unknown) => unknown) => {
    if (op === "delete") db.deletes.push({ table, ...filters });
    return resolve({ error: op === "delete" ? db.deleteError : null });
  };
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: db.user } }) }, from: (t: string) => builder(t) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/impersonation", () => ({
  assertNotImpersonating: async () => {
    if (db.impersonating) throw new Error("Görünüm modundasınız (salt okunur) -- değişiklik yapılamaz.");
  },
}));
vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));

import { setChecklistMark } from "@/app/coach/checklist/actions";

beforeEach(() => {
  db.roster = [STUDENT];
  db.upserts = [];
  db.deletes = [];
  db.upsertError = null;
  db.deleteError = null;
  db.rosterError = null;
  db.user = { id: COACH };
  db.impersonating = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("setChecklistMark", () => {
  it("hide remembers the student as hidden for good", async () => {
    expect(await setChecklistMark(STUDENT, "hide")).toEqual({ ok: true });
    expect(db.upserts).toEqual([{ coach_id: COACH, student_id: STUDENT, title: "checklist:hidden" }]);
  });

  it("'Bugün halloldu' remembers it for today only (the key carries the date)", async () => {
    expect(await setChecklistMark(STUDENT, "doneToday")).toEqual({ ok: true });
    expect(db.upserts).toEqual([{ coach_id: COACH, student_id: STUDENT, title: `checklist:done:${TODAY}` }]);
    // and clears this coach's older "done" notes (earlier days), so they do not pile up
    expect(db.deletes).toEqual([
      { table: "coach_alert_dismissals", coach_id: COACH, "like:title": "checklist:done:%", "lt:title": `checklist:done:${TODAY}` },
    ]);
  });

  it("unhide and undo remove exactly their own note, for this coach and student", async () => {
    expect(await setChecklistMark(STUDENT, "unhide")).toEqual({ ok: true });
    expect(await setChecklistMark(STUDENT, "undoDone")).toEqual({ ok: true });
    expect(db.deletes).toEqual([
      { table: "coach_alert_dismissals", coach_id: COACH, student_id: STUDENT, title: "checklist:hidden" },
      { table: "coach_alert_dismissals", coach_id: COACH, student_id: STUDENT, title: `checklist:done:${TODAY}` },
    ]);
    expect(db.upserts).toEqual([]);
  });

  it("a student that is not the coach's is refused and nothing is written", async () => {
    db.roster = [];
    expect(await setChecklistMark(STUDENT, "hide")).toEqual({ ok: false, error: "Bu öğrenci sana atanmamış." });
    expect(db.upserts).toEqual([]);
  });

  it("every refusal is a readable result, never a throw", async () => {
    expect(await setChecklistMark("not-a-uuid", "hide")).toEqual({ ok: false, error: "Geçersiz kimlik." });
    expect(await setChecklistMark(STUDENT, "explode" as never)).toEqual({ ok: false, error: "Geçersiz işlem." });
    db.user = null;
    expect(await setChecklistMark(STUDENT, "hide")).toEqual({ ok: false, error: "Oturum bulunamadı." });
    db.user = { id: COACH };
    db.impersonating = true;
    const viewing = await setChecklistMark(STUDENT, "hide");
    expect(viewing.ok).toBe(false);
    expect(db.upserts).toEqual([]);
  });

  it("a database failure comes back as the generic message (the cause is only logged), and the page does not break", async () => {
    db.upsertError = { code: "42501", message: "permission denied for table coach_alert_dismissals" };
    const result = await setChecklistMark(STUDENT, "hide");
    expect(result).toEqual({ ok: false, error: "Beklenmeyen bir hata oluştu, lütfen tekrar deneyin." });
    expect(JSON.stringify(result)).not.toContain("permission denied");
  });
});
