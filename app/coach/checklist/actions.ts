"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";

import { createClient } from "@/lib/supabase/server";
import { assertNotImpersonating } from "@/lib/impersonation";
import { GENERIC_DB_ERROR } from "@/lib/errors";
import { parseInput, uuidSchema } from "@/lib/validation";
import { HIDDEN_KEY, doneKey } from "@/lib/checklist-memory";

// The Check List's two buttons on a student's card, and their undo:
//   hide / unhide          take the student off the list for good (a test account, say) / bring them back
//   doneToday / undoDone   "Bugün halloldu": the card leaves the list for today only / is put back
// What is remembered, and how, is lib/checklist-memory.ts. Every answer is a result, never a throw: an error thrown by a server action the
// browser called reaches the page as an unreadable "Minified React error #441" in production.

export type ChecklistMark = "hide" | "unhide" | "doneToday" | "undoDone";
export type ChecklistActionResult = { ok: true } | { ok: false; error: string };

const markSchema = z.enum(["hide", "unhide", "doneToday", "undoDone"], "Geçersiz işlem.");

// Same day rule as the page (UTC), so the card a coach marks done is the one the page then leaves out.
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function fail(error: string): ChecklistActionResult {
  return { ok: false, error };
}

export async function setChecklistMark(studentId: string, mark: ChecklistMark): Promise<ChecklistActionResult> {
  try {
    await assertNotImpersonating();
    const studentIdV = parseInput(uuidSchema, studentId);
    const markV = parseInput(markSchema, mark);
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Oturum bulunamadı.");

    // Only one's own students: row-level security would let a coach write a note about any id.
    const { data: link, error: linkError } = await supabase
      .from("coach_students")
      .select("student_id")
      .eq("coach_id", user.id)
      .eq("student_id", studentIdV)
      .maybeSingle();
    if (linkError) throw linkError;
    if (!link) return fail("Bu öğrenci sana atanmamış.");

    const title = markV === "hide" || markV === "unhide" ? HIDDEN_KEY : doneKey(todayISO());
    if (markV === "hide" || markV === "doneToday") {
      const { error } = await supabase
        .from("coach_alert_dismissals")
        .upsert({ coach_id: user.id, student_id: studentIdV, title }, { onConflict: "coach_id,student_id,title" });
      if (error) throw error;
      if (markV === "doneToday") {
        // Yesterday's and older "Bugün halloldu" notes mean nothing any more: clear them so they do not pile up. Best effort. (The
        // dates in the titles sort the same as the dates themselves.)
        await supabase.from("coach_alert_dismissals").delete().eq("coach_id", user.id).like("title", "checklist:done:%").lt("title", title);
      }
    } else {
      const { error } = await supabase
        .from("coach_alert_dismissals")
        .delete()
        .eq("coach_id", user.id)
        .eq("student_id", studentIdV)
        .eq("title", title);
      if (error) throw error;
    }

    revalidatePath("/coach/checklist");
    return { ok: true };
  } catch (e) {
    // A refusal that is already a readable message (a bad id, impersonation) is passed on; anything from the database is logged and
    // replaced by the generic message.
    if (e instanceof Error && !("code" in e) && /^(Geçersiz|Görünüm modundasınız|Oturum)/.test(e.message)) return fail(e.message);
    console.error("[setChecklistMark]", e);
    Sentry.captureException(e);
    return fail(GENERIC_DB_ERROR);
  }
}
