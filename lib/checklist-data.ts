import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchMaarifGradesByIds } from "@/lib/maarif-grade";
import { weekDates } from "@/lib/date";
import { fetchAllPages } from "@/lib/paged-select";
import { studyStatusSelect } from "@/lib/task-study-status";
import { usesPhotoWorkflow } from "@/lib/photo-workflow";
import { MISSING_TASKS_WINDOW_DAYS, type MissingTaskInput } from "@/lib/missing-tasks";
import { fetchStudentActivity, NO_ACTIVITY, PREV_WEEK_COLUMNS, prevWeekFromTaskRows, type PrevWeekTaskRow } from "@/lib/coach-dashboard-activity";
import { buildCoachAlerts } from "@/lib/coach-alerts";
import { HIDDEN_KEY, doneKey } from "@/lib/checklist-memory";
import { mergeContacts, type ContactRow, type ProfileRow } from "@/lib/checklist-contacts";
import {
  UNMARKED_WINDOW_DAYS,
  buildChecklistCards,
  type ChecklistResult,
  type TodayTask,
  type UnmarkedTaskRow,
} from "@/lib/checklist-cards";
import type { RosterStudent } from "@/app/coach/dashboard/types";

// Reads everything the coach's Check List needs and turns it into cards (lib/checklist-cards.ts). The alert rules are the dashboard's own
// (lib/coach-alerts.ts); on top of them it reads each student's phone numbers, this week's completion, today's tasks, the tasks that were
// never ticked, and what the coach hid or marked done.

export type ChecklistData = ChecklistResult & {
  // True when one of the reads failed: the lists above may then be incomplete, and the page says so instead of showing "nothing to do".
  degraded: boolean;
};

function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isoTimestampDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}

const EMPTY: ChecklistData = { cards: [], doneToday: [], hidden: [], degraded: false };

export async function fetchChecklist(supabase: SupabaseClient, coachId: string, today: string): Promise<ChecklistData> {
  const [{ data: rosterLinks, error: linksError }, { data: reportCardRows, error: reportCardsError }] = await Promise.all([
    supabase.from("coach_students").select("student_id").eq("coach_id", coachId),
    supabase.from("student_report_cards").select("id, student_id, cycle_number, generated_at").eq("coach_id", coachId).eq("status", "draft"),
  ]);
  const studentIds = (rosterLinks ?? []).map((l) => l.student_id as string);
  if (studentIds.length === 0) return { ...EMPTY, degraded: !!linksError || !!reportCardsError };

  const week = weekDates(today);
  const prevWeekMonday = addDaysISO(week[0], -7);
  const prevWeekSunday = addDaysISO(week[0], -1);
  const studyCol = await studyStatusSelect(supabase);

  const [
    { data: profileRows, error: profilesError },
    activity,
    { data: missingExamRows, error: missingExamsError },
    gradeById,
    { data: pastDueRows, error: pastDueError },
    weekResult,
    unmarkedResult,
    { data: memoryRows, error: memoryError },
    contactsResult,
  ] = await Promise.all([
    supabase.from("profiles").select("id, full_name, exam_type, is_active, phone, parent_name, parent_phone").in("id", studentIds),
    // null when it could not be read: "nobody is active" would then be a lie (see below).
    fetchStudentActivity(supabase, studentIds, { recentSince: isoTimestampDaysAgo(3), prevFrom: prevWeekMonday, prevTo: prevWeekSunday }).catch(() => null),
    supabase
      .from("student_tasks")
      .select("id, student_id, task_type, task_date, title, course_id, total_count, correct_count, wrong_count, empty_count, subject_scores")
      .in("student_id", studentIds)
      .in("task_type", ["general_exam", "branch_exam"])
      .eq("analysis_pending", true)
      .order("task_date", { ascending: true }),
    fetchMaarifGradesByIds(supabase, "profiles", studentIds),
    supabase
      .from("student_tasks")
      .select("id, student_id, task_date, task_type, course_id, title, status, is_approved_by_coach, evidence_image_paths, evidence_review_status, postponed_to")
      .in("student_id", studentIds)
      .lt("task_date", today)
      .gte("task_date", addDaysISO(today, -MISSING_TASKS_WINDOW_DAYS))
      .in("status", ["pending", "not_done"]),
    fetchAllPages<PrevWeekTaskRow>((from, to, withCount) =>
      supabase
        .from("student_tasks")
        .select(PREV_WEEK_COLUMNS + studyCol, withCount ? { count: "exact" } : undefined)
        .in("student_id", studentIds)
        .gte("task_date", week[0])
        .lte("task_date", week[6])
        .order("id", { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: PrevWeekTaskRow[] | null; error: unknown; count?: number | null }>,
    ),
    // Paged: a whole roster's last days can pass the 1000 rows one request returns, and the rest would silently be missing.
    fetchAllPages<UnmarkedTaskRow>((from, to, withCount) =>
      supabase
        .from("student_tasks")
        .select("id, student_id, title, task_date, task_type, course_id, is_approved_by_coach, postponed_to, status", withCount ? { count: "exact" } : undefined)
        .in("student_id", studentIds)
        .eq("status", "pending")
        .lt("task_date", today)
        .gte("task_date", addDaysISO(today, -UNMARKED_WINDOW_DAYS))
        .order("id", { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: UnmarkedTaskRow[] | null; error: unknown; count?: number | null }>,
    ),
    // What the coach hid or marked done: unreadable only if migration 0142 was never run -- then nothing is hidden.
    supabase.from("coach_alert_dismissals").select("student_id, title").eq("coach_id", coachId).in("title", [HIDDEN_KEY, doneKey(today)]),
    // The students' and their parents' LOGIN numbers (migration 0143). Missing until that is run: the profile's numbers are used then.
    supabase.rpc("coach_roster_contacts", { p_student_ids: studentIds }),
  ]);

  if (contactsResult.error) console.warn("[fetchChecklist] coach_roster_contacts unavailable (migration 0143 not run yet?):", contactsResult.error.message ?? contactsResult.error);
  const roster = mergeContacts((profileRows ?? []) as ProfileRow[], contactsResult.error ? [] : ((contactsResult.data ?? []) as ContactRow[]));
  const rosterStudents = roster as RosterStudent[];

  // The same photo-workflow rule as the dashboard: only those cohorts have the "tamamlanmayan görevler" alert.
  const photoStudentIds = new Set(
    roster.filter((s) => usesPhotoWorkflow({ examType: s.exam_type, maarifGrade: gradeById.get(s.id) ?? null })).map((s) => s.id),
  );
  const lgsTaskRows = (pastDueRows ?? []).filter((r) => photoStudentIds.has(r.student_id));
  const builtAlerts = buildCoachAlerts(
    rosterStudents,
    activity ?? NO_ACTIVITY,
    missingExamRows ?? [],
    reportCardRows ?? [],
    lgsTaskRows as (MissingTaskInput & { student_id: string; title: string })[],
    today,
    photoStudentIds,
  );
  // Without the activity read every student would count as "not active": say nothing about activity and completion rather than that.
  const alerts = activity ? builtAlerts : { ...builtAlerts, inactive: [], lowPerformance: [] };

  const weekRows = weekResult.data;
  const todayTasks = new Map<string, TodayTask[]>();
  for (const r of weekRows) {
    if (r.task_date !== today) continue;
    todayTasks.set(r.student_id, [...(todayTasks.get(r.student_id) ?? []), { title: r.title ?? "", status: r.status }]);
  }

  const hiddenIds = new Set<string>();
  const doneTodayIds = new Set<string>();
  if (!memoryError) {
    for (const m of memoryRows ?? []) (m.title === HIDDEN_KEY ? hiddenIds : doneTodayIds).add(m.student_id as string);
  }

  const result = buildChecklistCards({
    roster,
    alerts,
    unmarked: unmarkedResult.data,
    weekBuckets: prevWeekFromTaskRows(weekRows),
    todayTasks,
    hiddenIds,
    doneTodayIds,
    today,
  });

  return {
    ...result,
    degraded: !!(
      linksError ||
      reportCardsError ||
      profilesError ||
      missingExamsError ||
      pastDueError ||
      unmarkedResult.error ||
      weekResult.error ||
      memoryError ||
      !activity
    ),
  };
}
