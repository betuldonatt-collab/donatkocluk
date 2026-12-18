import { describe, expect, it } from "vitest";

import type { CoachAlerts, RosterStudent } from "@/app/coach/dashboard/types";
import { buildChecklistCards, findUnmarkedTasks, subjectsOf, type BuildChecklistInput, type ChecklistProfile, type UnmarkedTaskRow } from "./checklist-cards";

const TODAY = "2026-10-26";
const profile = (id: string, name: string | null, over: Partial<ChecklistProfile> = {}): ChecklistProfile => ({
  id,
  full_name: name,
  phone: "0543 204 66 83",
  parents: [],
  ...over,
});
const asRoster = (p: ChecklistProfile): RosterStudent => ({ id: p.id, full_name: p.full_name });

const ayse = profile("s-ayse", "Ayşe Yılmaz");
const mert = profile("s-mert", "Mert Kaya");
const zeynep = profile("s-zeynep", "Zeynep Demir");

const noAlerts: CoachAlerts = { inactive: [], lowPerformance: [], missingExams: [], pendingReportCards: [], lgsMissingTasks: [] };
const exam = (student: ChecklistProfile, title: string) => ({
  student: asRoster(student),
  taskId: `t-${title}`,
  title,
  taskDate: "2026-10-20",
  taskType: "general_exam" as const,
  courseId: null,
  totalCount: null,
  correctCount: null,
  wrongCount: null,
  emptyCount: null,
  subjectScores: null,
});
const row = (studentId: string, title: string, over: Partial<UnmarkedTaskRow> = {}): UnmarkedTaskRow => ({
  student_id: studentId,
  title,
  task_date: "2026-10-25",
  task_type: "question_bank",
  course_id: "tyt-matematik",
  is_approved_by_coach: true,
  postponed_to: null,
  status: "pending",
  ...over,
});
const input = (over: Partial<BuildChecklistInput> = {}): BuildChecklistInput => ({
  roster: [ayse, mert, zeynep],
  alerts: noAlerts,
  unmarked: [],
  weekBuckets: new Map(),
  todayTasks: new Map(),
  hiddenIds: new Set(),
  doneTodayIds: new Set(),
  today: TODAY,
  ...over,
});

describe("findUnmarkedTasks", () => {
  it("lists past-due tasks left on pending, newest day first", () => {
    const rows = [row("s-ayse", "A", { task_date: "2026-10-24" }), row("s-ayse", "B", { task_date: "2026-10-25" })];
    expect(findUnmarkedTasks(rows, TODAY).map((r) => r.title)).toEqual(["B", "A"]);
  });

  it("leaves out everything that is not 'forgot to tick it'", () => {
    const rows = [
      row("s", "today", { task_date: TODAY }), // not past yet
      row("s", "too old", { task_date: "2026-10-22" }), // outside the 3-day window
      row("s", "done", { status: "done" }),
      row("s", "marked not done", { status: "not_done" }), // she did tick it: not done
      row("s", "kitap", { task_type: "reading" }),
      row("s", "not approved", { is_approved_by_coach: false }),
      row("s", "handed out again", { postponed_to: "2026-10-27" }),
    ];
    expect(findUnmarkedTasks(rows, TODAY)).toEqual([]);
  });
});

describe("subjectsOf and the counts on a card's reasons", () => {
  it("names the subjects the way students know them, most tasks first, at most three, each once", () => {
    const tasks = [
      { course_id: "tyt-fizik" },
      { course_id: "tyt-matematik" },
      { course_id: "ayt-matematik" }, // the same subject name as TYT Matematik: counted together
      { course_id: "tyt-turkce" },
      { course_id: "lgs-fen-bilimleri" },
    ];
    expect(subjectsOf(tasks)).toEqual(["Matematik", "Fen Bilimleri", "Fizik"]);
  });

  it("a task without a known course adds nothing", () => {
    expect(subjectsOf([{ course_id: null }, { course_id: "not-a-course" }])).toEqual([]);
  });

  it("the unticked-tasks reason carries how many and which subjects", () => {
    const { cards } = buildChecklistCards(
      input({ unmarked: [row("s-ayse", "A", { course_id: "tyt-matematik" }), row("s-ayse", "B", { course_id: "tyt-matematik" }), row("s-ayse", "C", { course_id: "tyt-fizik" })] }),
    );
    const reason = cards[0].reasons.find((r) => r.kind === "unmarked");
    expect(reason).toMatchObject({ count: 3, subjects: ["Matematik", "Fizik"] });
  });
});

describe("buildChecklistCards", () => {
  it("one card per student with every reason on it, instead of one row per alert", () => {
    const { cards } = buildChecklistCards(
      input({
        alerts: { ...noAlerts, inactive: [{ student: asRoster(ayse) }], missingExams: [exam(ayse, "TYT 3"), exam(ayse, "TYT 4")] },
        unmarked: [row("s-ayse", "Fen testi")],
      }),
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].student.id).toBe("s-ayse");
    expect(cards[0].reasons.map((r) => r.kind).sort()).toEqual(["analysis", "inactive", "unmarked"]);
    const analysis = cards[0].reasons.find((r) => r.kind === "analysis");
    expect(analysis?.items).toEqual(["TYT 3", "TYT 4"]);
  });

  it("a student with nothing to chase has no card", () => {
    expect(buildChecklistCards(input()).cards).toEqual([]);
  });

  it("puts the student with the most to chase first, then by name", () => {
    const { cards } = buildChecklistCards(
      input({
        alerts: { ...noAlerts, inactive: [{ student: asRoster(zeynep) }, { student: asRoster(ayse) }], lowPerformance: [{ student: asRoster(mert), completionPct: 30 }] },
        unmarked: [row("s-zeynep", "x")],
      }),
    );
    // zeynep: inactive 4 + unmarked 4; ayse: inactive 4; mert: low performance 2
    expect(cards.map((c) => c.student.id)).toEqual(["s-zeynep", "s-ayse", "s-mert"]);
  });

  it("hidden students (test accounts) never get a card, and are listed separately so they can be brought back", () => {
    const result = buildChecklistCards(input({ alerts: { ...noAlerts, inactive: [{ student: asRoster(ayse) }, { student: asRoster(mert) }] }, hiddenIds: new Set(["s-ayse"]) }));
    expect(result.cards.map((c) => c.student.id)).toEqual(["s-mert"]);
    expect(result.hidden.map((p) => p.id)).toEqual(["s-ayse"]);
  });

  it("a card marked 'Bugün halloldu' moves out of the list into the done-today list", () => {
    const result = buildChecklistCards(input({ alerts: { ...noAlerts, inactive: [{ student: asRoster(ayse) }, { student: asRoster(mert) }] }, doneTodayIds: new Set(["s-ayse"]) }));
    expect(result.cards.map((c) => c.student.id)).toEqual(["s-mert"]);
    expect(result.doneToday.map((c) => c.student.id)).toEqual(["s-ayse"]);
  });

  it("a deactivated student gets no card", () => {
    const gone = profile("s-gone", "Eski", { is_active: false });
    const { cards } = buildChecklistCards(input({ roster: [gone], alerts: { ...noAlerts, inactive: [{ student: asRoster(gone) }] } }));
    expect(cards).toEqual([]);
  });

  it("carries the week's completion and today's tasks for the call or message", () => {
    const { cards } = buildChecklistCards(
      input({
        alerts: { ...noAlerts, inactive: [{ student: asRoster(ayse) }] },
        weekBuckets: new Map([["s-ayse", { done: 30, total: 120 }]]),
        todayTasks: new Map([["s-ayse", [{ title: "Matematik 30 soru", status: "pending" }]]]),
      }),
    );
    expect(cards[0].weekCompletionPct).toBe(25);
    expect(cards[0].todayTasks).toEqual([{ title: "Matematik 30 soru", status: "pending" }]);
  });

  it("no week completion when the student has no task this week", () => {
    const { cards } = buildChecklistCards(input({ alerts: { ...noAlerts, inactive: [{ student: asRoster(ayse) }] } }));
    expect(cards[0].weekCompletionPct).toBeNull();
    expect(cards[0].todayTasks).toEqual([]);
  });

  it("the report card reason lists its periods in order", () => {
    const { cards } = buildChecklistCards(
      input({
        alerts: {
          ...noAlerts,
          pendingReportCards: [
            { student: asRoster(ayse), reportCardId: "r2", cycleNumber: 3, generatedAt: "2026-10-20T00:00:00Z" },
            { student: asRoster(ayse), reportCardId: "r1", cycleNumber: 2, generatedAt: "2026-10-10T00:00:00Z" },
          ],
        },
      }),
    );
    expect(cards[0].reasons[0].cycles).toEqual([2, 3]);
  });
});
