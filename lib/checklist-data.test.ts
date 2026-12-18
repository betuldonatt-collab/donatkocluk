import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchChecklist } from "./checklist-data";
import { resetStudyStatusProbe } from "./task-study-status";

const COACH = "coach1";
const TODAY = "2026-10-26"; // a Monday

type Row = Record<string, unknown>;
type Call = [string, unknown[]];
type World = {
  students: Row[];
  reportCards: Row[];
  exams: Row[];
  pastDue: Row[];
  unmarked: Row[];
  weekRows: Row[];
  dismissals: Row[];
  rpcRows: Row[];
  rpcThrows: boolean;
  failTable: string | null;
  // coach_roster_contacts (migration 0143): the login numbers; `contactsMissing` = the function does not exist yet.
  contacts: Row[];
  contactsMissing: boolean;
};

const profile = (id: string, name: string, over: Row = {}): Row => ({
  id,
  full_name: name,
  exam_type: "YKS",
  is_active: true,
  phone: "0543 204 66 83",
  parent_name: "Eda Hn",
  parent_phone: "0532 111 22 33",
  ...over,
});

function freshWorld(): World {
  return {
    students: [],
    reportCards: [],
    exams: [],
    pastDue: [],
    unmarked: [],
    weekRows: [],
    dismissals: [],
    rpcRows: [],
    rpcThrows: false,
    failTable: null,
    contacts: [],
    contactsMissing: false,
  };
}
let world = freshWorld();

const has = (calls: Call[], method: string, pred: (args: unknown[]) => boolean = () => true) => calls.some(([m, a]) => m === method && pred(a));

function answer(table: string, calls: Call[]): { data: Row[] | null; error: unknown } {
  if (world.failTable === table) return { data: null, error: { message: `${table} failed` } };
  const select = String((calls.find(([m]) => m === "select")?.[1] ?? [])[0] ?? "");
  switch (table) {
    case "coach_students":
      return { data: world.students.map((s) => ({ student_id: s.id })), error: null };
    case "student_report_cards":
      return { data: world.reportCards, error: null };
    case "profiles":
      // the roster read, or the Maarif flag read (no Maarif students here)
      return { data: select.startsWith("id, full_name") ? world.students : [], error: null };
    case "coach_alert_dismissals":
      return { data: world.dismissals, error: null };
    case "student_tasks": {
      if (select === "study_status") return { data: null, error: { message: "no such column" } }; // the probe: column not there yet
      if (has(calls, "eq", (a) => a[0] === "analysis_pending")) return { data: world.exams, error: null };
      if (has(calls, "eq", (a) => a[0] === "status" && a[1] === "pending")) return { data: world.unmarked, error: null };
      if (has(calls, "in", (a) => a[0] === "status")) return { data: world.pastDue, error: null };
      return { data: world.weekRows, error: null };
    }
    default:
      return { data: [], error: null };
  }
}

function fakeSupabase() {
  const from = (table: string) => {
    const calls: Call[] = [];
    const chain: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") return (resolve: (v: unknown) => unknown) => resolve(answer(table, calls));
          return (...args: unknown[]) => {
            calls.push([String(prop), args]);
            return chain;
          };
        },
      },
    );
    return chain;
  };
  const rpc = async (name: string) => {
    if (name === "coach_roster_contacts") {
      return world.contactsMissing ? { data: null, error: { message: "Could not find the function public.coach_roster_contacts" } } : { data: world.contacts, error: null };
    }
    if (world.rpcThrows) throw new Error("rpc down");
    return { data: world.rpcRows, error: null };
  };
  return { from, rpc } as never;
}

beforeEach(() => {
  world = freshWorld();
  resetStudyStatusProbe();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const unmarkedRow = (studentId: string, title: string): Row => ({
  student_id: studentId,
  title,
  task_date: "2026-10-25",
  task_type: "question_bank",
  course_id: "tyt-matematik",
  is_approved_by_coach: true,
  postponed_to: null,
  status: "pending",
});

describe("fetchChecklist", () => {
  it("a coach with no students gets an empty, healthy list", async () => {
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data).toEqual({ cards: [], doneToday: [], hidden: [], degraded: false });
  });

  it("builds one card per student that has something to chase, with the number and today's tasks", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz"), profile("s-mert", "Mert Kaya")];
    world.rpcRows = [
      { student_id: "s-ayse", recently_active: true, prev_total: 0, prev_done: 0 },
      { student_id: "s-mert", recently_active: true, prev_total: 0, prev_done: 0 },
    ];
    world.unmarked = [unmarkedRow("s-ayse", "Fen testi")];
    world.weekRows = [{ student_id: "s-ayse", task_date: TODAY, status: "pending", task_type: "question_bank", course_id: "tyt-matematik", title: "Matematik 30 soru", total_count: 30 }];
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);

    expect(data.degraded).toBe(false);
    expect(data.cards.map((c) => c.student.id)).toEqual(["s-ayse"]); // Mert is active and has nothing unmarked
    const card = data.cards[0];
    expect(card.student.phone).toBe("0543 204 66 83");
    expect(card.reasons.map((r) => r.kind)).toContain("unmarked");
    expect(card.todayTasks).toEqual([{ title: "Matematik 30 soru", status: "pending" }]);
  });

  it("the numbers on a card are the LOGIN numbers (student and linked parents), not the optional profile fields", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz", { phone: "0555 000 00 00", parent_name: "Eski Veli", parent_phone: "0555 111 11 11" })];
    world.contacts = [
      { student_id: "s-ayse", kind: "student", full_name: "Ayşe Yılmaz", phone: "905432046683" },
      { student_id: "s-ayse", kind: "parent", full_name: "Eda Yılmaz", phone: "905321112233" },
    ];
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.cards[0].student.phone).toBe("905432046683");
    expect(data.cards[0].student.parents).toEqual([{ name: "Eda Yılmaz", phone: "905321112233" }]);
    expect(data.degraded).toBe(false);
  });

  it("before migration 0143 (no contacts function) the profile's numbers are used, and the page is not marked incomplete", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz", { phone: "0555 000 00 00", parent_name: "Eda Hn", parent_phone: "0532 111 22 33" })];
    world.contactsMissing = true;
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.cards[0].student.phone).toBe("0555 000 00 00");
    expect(data.cards[0].student.parents).toEqual([{ name: "Eda Hn", phone: "0532 111 22 33" }]);
    expect(data.degraded).toBe(false);
  });

  it("a student whose tasks nobody touched is 'not active'", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz")];
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.cards[0].reasons.map((r) => r.kind)).toContain("inactive");
    expect(data.degraded).toBe(false);
  });

  it("when the activity cannot be read it does NOT call everyone 'not active', and says the list may be incomplete", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz"), profile("s-mert", "Mert Kaya")];
    world.rpcThrows = true;
    world.unmarked = [unmarkedRow("s-mert", "Fizik testi")];
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.degraded).toBe(true);
    const kinds = data.cards.flatMap((c) => c.reasons.map((r) => r.kind));
    expect(kinds).not.toContain("inactive");
    expect(data.cards.map((c) => c.student.id)).toEqual(["s-mert"]); // what could be worked out is still shown
  });

  it("a failed read of tasks is reported as incomplete, not as 'nothing to do'", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz")];
    world.failTable = "student_tasks";
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.degraded).toBe(true);
  });

  it("hides what the coach hid, and moves what she marked done today", async () => {
    world.students = [profile("s-test", "Test Hesabı"), profile("s-ayse", "Ayşe Yılmaz"), profile("s-mert", "Mert Kaya")];
    world.dismissals = [
      { student_id: "s-test", title: "checklist:hidden" },
      { student_id: "s-ayse", title: `checklist:done:${TODAY}` },
    ];
    // nobody is active -> every student would have a card without the notes
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.cards.map((c) => c.student.id)).toEqual(["s-mert"]);
    expect(data.doneToday.map((c) => c.student.id)).toEqual(["s-ayse"]);
    expect(data.hidden.map((p) => p.id)).toEqual(["s-test"]);
  });

  it("the memory table missing (migration not run) shows everyone and warns, instead of failing", async () => {
    world.students = [profile("s-ayse", "Ayşe Yılmaz")];
    world.failTable = "coach_alert_dismissals";
    const data = await fetchChecklist(fakeSupabase(), COACH, TODAY);
    expect(data.cards.map((c) => c.student.id)).toEqual(["s-ayse"]);
    expect(data.degraded).toBe(true);
  });
});
