import { completionPercent } from "@/lib/completion";
import { isKitapOkumaTask } from "@/lib/missing-tasks";
import { findCourseById } from "@/lib/curriculum";
import type { MessageReason } from "@/lib/checklist-messages";
import type { CoachAlerts } from "@/app/coach/dashboard/types";

// The coach's Check List (app/coach/checklist): ONE card per student with everything about them that needs the coach today, instead of the
// same student's name scattered over many list rows. This file only decides who gets a card and what is on it; reading the data is
// lib/checklist-data.ts, drawing it is the page.

// A parent the coach can write to or call: a parent account linked to the student (its login number), or, when none is linked, the name and
// number typed into the student's profile.
export type ParentContact = { name: string | null; phone: string | null };

export type ChecklistProfile = {
  id: string;
  full_name: string | null;
  exam_type?: "YKS" | "LGS";
  is_active?: boolean | null;
  // The student's own number: the login number when known, else the one typed into the profile.
  phone: string | null;
  parents: ParentContact[];
};

export type TodayTask = { title: string; status: string };

// A task of the student that is past its day and still "pending": the student never ticked it either way.
export type UnmarkedTaskRow = {
  student_id: string;
  title: string;
  task_date: string;
  task_type: string;
  course_id: string | null;
  is_approved_by_coach: boolean;
  postponed_to?: string | null;
  status: string;
};

export type ChecklistReason = {
  kind: MessageReason;
  label: string;
  // One short line for the card.
  detail: string;
  // What the message is about (task or exam titles), passed on to the draft.
  items?: string[];
  // Unfinished / unticked tasks: how many, and in which subjects ("Matematik", "Fen Bilimleri"; most tasks first, at most 3). The
  // drafts say "3 görevin açık, Matematik ve Fen tarafında" instead of listing every task.
  count?: number;
  subjects?: string[];
  completionPct?: number;
  cycles?: number[];
};

export type ChecklistCard = {
  student: ChecklistProfile;
  reasons: ChecklistReason[];
  // This week's effort-weighted completion, null when the student has no task this week.
  weekCompletionPct: number | null;
  todayTasks: TodayTask[];
};

// How far back "did not tick it" looks: yesterday and the two days before. Older ones were dealt with already (or are the LGS
// "Tamamlanmayan Görevler" list, which keeps its own, longer window).
export const UNMARKED_WINDOW_DAYS = 3;

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Past-due tasks (within the window) the student left on "pending". Kitap Okuma is never chased (the coach asked for it to be left out,
// like everywhere else), a task the coach has not approved is not hers to chase, and one handed out again on a later day is dealt with.
export function findUnmarkedTasks(rows: UnmarkedTaskRow[], today: string): UnmarkedTaskRow[] {
  const earliest = shiftIso(today, -UNMARKED_WINDOW_DAYS);
  return rows
    .filter(
      (r) =>
        r.status === "pending" &&
        r.task_date < today &&
        r.task_date >= earliest &&
        r.is_approved_by_coach &&
        !r.postponed_to &&
        !isKitapOkumaTask(r),
    )
    .sort((a, b) => (a.task_date < b.task_date ? 1 : a.task_date > b.task_date ? -1 : 0));
}

// How much the situation weighs when the cards are put in order: the most to chase first.
const REASON_WEIGHT: Record<MessageReason, number> = {
  missingTasks: 5,
  unmarked: 4,
  inactive: 4,
  analysis: 3,
  reportCard: 2,
  lowPerformance: 2,
};

const nameOf = (p: ChecklistProfile) => p.full_name?.trim() || "Öğrenci";

const byWeightThenName = (a: ChecklistCard, b: ChecklistCard) => {
  const weight = (c: ChecklistCard) => c.reasons.reduce((sum, r) => sum + REASON_WEIGHT[r.kind], 0);
  return weight(b) - weight(a) || nameOf(a.student).localeCompare(nameOf(b.student), "tr");
};

export type BuildChecklistInput = {
  roster: ChecklistProfile[];
  alerts: CoachAlerts;
  unmarked: UnmarkedTaskRow[];
  // This week's effort-weighted done/total per student (lib/effort-weight.ts via lib/coach-dashboard-activity.ts).
  weekBuckets: Map<string, { done: number; total: number }>;
  // Today's tasks per student id.
  todayTasks: Map<string, TodayTask[]>;
  // Students the coach hid for good (test accounts and the like).
  hiddenIds: Set<string>;
  // Students whose card she marked "Bugün halloldu" today.
  doneTodayIds: Set<string>;
  today: string;
};

export type ChecklistResult = {
  cards: ChecklistCard[];
  doneToday: ChecklistCard[];
  hidden: ChecklistProfile[];
};

const MAX_SUBJECTS = 3;

// The subjects the given tasks belong to, as the students know them ("Matematik", not "TYT Matematik"), the one with the most tasks first.
// A task whose course is not a curriculum course (a routine without one, say) adds nothing.
export function subjectsOf(tasks: { course_id: string | null }[]): string[] {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const name = findCourseById(t.course_id)?.name;
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"))
    .slice(0, MAX_SUBJECTS)
    .map(([name]) => name);
}

function listTitles(titles: string[], max = 3): string {
  const shown = titles.slice(0, max).join(", ");
  return titles.length > max ? `${shown} +${titles.length - max}` : shown;
}

export function buildChecklistCards(input: BuildChecklistInput): ChecklistResult {
  const { roster, alerts, unmarked, weekBuckets, todayTasks, hiddenIds, doneTodayIds, today } = input;
  // A deactivated student is not chased at all.
  const active = roster.filter((p) => p.is_active !== false);
  const reasonsByStudent = new Map<string, ChecklistReason[]>();
  const add = (studentId: string, reason: ChecklistReason) => reasonsByStudent.set(studentId, [...(reasonsByStudent.get(studentId) ?? []), reason]);

  for (const { student } of alerts.inactive) {
    add(student.id, { kind: "inactive", label: "Aktif değil", detail: "Son 3 gündür görevlerinde hareket yok." });
  }

  const unmarkedByStudent = new Map<string, UnmarkedTaskRow[]>();
  for (const row of findUnmarkedTasks(unmarked, today)) unmarkedByStudent.set(row.student_id, [...(unmarkedByStudent.get(row.student_id) ?? []), row]);
  for (const [studentId, rows] of unmarkedByStudent) {
    const titles = rows.map((r) => r.title);
    add(studentId, {
      kind: "unmarked",
      label: "Görevleri işaretlenmemiş",
      detail: `${rows.length} görev: ${listTitles(titles)}`,
      items: titles,
      count: rows.length,
      subjects: subjectsOf(rows),
    });
  }

  for (const { student, tasks } of alerts.lgsMissingTasks) {
    const titles = tasks.map((t) => t.title);
    add(student.id, {
      kind: "missingTasks",
      label: "Tamamlanmayan görevler",
      detail: `${tasks.length} görev: ${listTitles(titles)}`,
      items: titles,
      count: tasks.length,
      subjects: subjectsOf(tasks),
    });
  }

  const examsByStudent = new Map<string, string[]>();
  for (const exam of alerts.missingExams) examsByStudent.set(exam.student.id, [...(examsByStudent.get(exam.student.id) ?? []), exam.title]);
  for (const [studentId, titles] of examsByStudent) {
    add(studentId, { kind: "analysis", label: "Analiz bekliyor", detail: listTitles(titles), items: titles });
  }

  for (const { student, completionPct } of alerts.lowPerformance) {
    add(student.id, { kind: "lowPerformance", label: "Düşük performans", detail: `Geçen hafta tamamlama oranı: %${Math.round(completionPct)}`, completionPct });
  }

  const cyclesByStudent = new Map<string, number[]>();
  for (const card of alerts.pendingReportCards) cyclesByStudent.set(card.student.id, [...(cyclesByStudent.get(card.student.id) ?? []), card.cycleNumber]);
  for (const [studentId, cycles] of cyclesByStudent) {
    const sorted = [...cycles].sort((a, b) => a - b);
    add(studentId, { kind: "reportCard", label: "Karne bekliyor", detail: `${sorted.join(", ")}. dönem karnesi taslak halinde.`, cycles: sorted });
  }

  const cards: ChecklistCard[] = [];
  const doneToday: ChecklistCard[] = [];
  for (const student of active) {
    if (hiddenIds.has(student.id)) continue;
    const reasons = reasonsByStudent.get(student.id);
    if (!reasons || reasons.length === 0) continue;
    const bucket = weekBuckets.get(student.id);
    const card: ChecklistCard = {
      student,
      reasons: [...reasons].sort((a, b) => REASON_WEIGHT[b.kind] - REASON_WEIGHT[a.kind]),
      weekCompletionPct: bucket ? completionPercent(bucket) : null,
      todayTasks: todayTasks.get(student.id) ?? [],
    };
    (doneTodayIds.has(student.id) ? doneToday : cards).push(card);
  }

  return {
    cards: cards.sort(byWeightThenName),
    doneToday: doneToday.sort(byWeightThenName),
    hidden: roster.filter((p) => hiddenIds.has(p.id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), "tr")),
  };
}
