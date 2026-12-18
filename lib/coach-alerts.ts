import { completionPercent } from "@/lib/completion";
import { findMissingTasks, type MissingTaskInput } from "@/lib/missing-tasks";
import type { StudentActivity } from "@/lib/coach-dashboard-activity";
import type {
  CoachAlerts,
  LgsMissingTasksAlert,
  MissingExamAlert,
  PendingReportCardAlert,
  RosterStudent,
} from "@/app/coach/dashboard/types";

// The coach dashboard's alert buckets (inactive student, low last-week completion, exam awaiting analysis, report card draft, LGS tasks
// not done). Moved here unchanged from app/coach/dashboard/page.tsx so the Check List page (app/coach/checklist) builds on the same rules.

// Pure aggregation over the roster + already-scoped task rows into the
// dashboard's 4 alert buckets. Kept separate from the fetch so the query
// shape and the bucketing logic can each be read on their own.
export function buildCoachAlerts(
  roster: RosterStudent[],
  activity: StudentActivity,
  missingExamRows: {
    id: string;
    student_id: string;
    task_type: string;
    task_date: string;
    title: string;
    course_id: string | null;
    total_count: number | null;
    correct_count: number | null;
    wrong_count: number | null;
    empty_count: number | null;
    subject_scores: MissingExamAlert["subjectScores"];
  }[],
  pendingReportCardRows: { id: string; student_id: string; cycle_number: number; generated_at: string }[],
  lgsTaskRows: (MissingTaskInput & { student_id: string; title: string })[],
  today: string,
  // LGS students and 7th graders: the cohorts whose tasks need a Kanit Fotografi (lib/photo-workflow.ts).
  photoStudentIds: Set<string>,
): CoachAlerts {
  const rosterById = new Map(roster.map((s) => [s.id, s]));

  // "Active" = a task touched after its creation in the last 3 days (counted by the database, migration 0134), and last week's completion per
  // student on the same effort-weighted math as every other percentage (lib/coach-dashboard-activity.ts), live on every render.
  const { activeIds, prevWeek: prevWeekBuckets } = activity;
  const inactive = roster.filter((s) => !activeIds.has(s.id)).map((student) => ({ student }));

  const lowPerformance = roster.flatMap((student) => {
    const b = prevWeekBuckets.get(student.id);
    const completionPct = b ? completionPercent(b) : null;
    return completionPct !== null && completionPct < 50 ? [{ student, completionPct }] : [];
  });

  // The query already scopes this to analysis_pending = true (the same
  // flag the student's own "Analiz Bekliyor" reminder and TaskModal's
  // analysis flow set/clear) -- so every row here genuinely is "declared
  // solved, analysis not done yet", not a heuristic guess off null counts.
  const missingExams = missingExamRows
    .map((r) => ({
      student: rosterById.get(r.student_id),
      taskId: r.id,
      title: r.title,
      taskDate: r.task_date,
      taskType: r.task_type as "general_exam" | "branch_exam",
      courseId: r.course_id,
      totalCount: r.total_count,
      correctCount: r.correct_count,
      wrongCount: r.wrong_count,
      emptyCount: r.empty_count,
      subjectScores: r.subject_scores,
    }))
    .filter((a): a is MissingExamAlert => !!a.student);

  const pendingReportCards = pendingReportCardRows
    .map((r) => ({
      student: rosterById.get(r.student_id),
      reportCardId: r.id,
      cycleNumber: r.cycle_number,
      generatedAt: r.generated_at,
    }))
    .filter((a): a is PendingReportCardAlert => !!a.student);

  // Same rule as the "Tamamlanmayan Görevler" card on each student's page
  // (lib/missing-tasks.ts): past-due, still not done, Kitap Okuma excluded,
  // photos already awaiting review excluded. LGS only -- the only cohort
  // with Kanıt Fotoğrafı.
  const lgsMissingTasks: LgsMissingTasksAlert[] = [];
  const tasksByStudent = new Map<string, typeof lgsTaskRows>();
  for (const row of lgsTaskRows) {
    const list = tasksByStudent.get(row.student_id) ?? [];
    list.push(row);
    tasksByStudent.set(row.student_id, list);
  }
  for (const student of roster) {
    if (!photoStudentIds.has(student.id)) continue;
    const missing = findMissingTasks(tasksByStudent.get(student.id) ?? [], today, { requiresPhoto: true });
    if (missing.length === 0) continue;
    lgsMissingTasks.push({
      student,
      tasks: missing.map(({ task, reason }) => ({
        id: task.id,
        task_date: task.task_date,
        title: task.title,
        course_id: task.course_id,
        reason,
      })),
    });
  }
  // The student with the most to chase first.
  lgsMissingTasks.sort((a, b) => b.tasks.length - a.tasks.length);

  return { inactive, lowPerformance, missingExams, pendingReportCards, lgsMissingTasks };
}
