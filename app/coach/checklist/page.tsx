import { createClient } from "@/lib/supabase/server";
import { getViewContext } from "@/lib/impersonation";
import { fetchChecklist, type ChecklistData } from "@/lib/checklist-data";
import { ChecklistClient } from "./_components/checklist-client";

// The coach's Check List: one card per student with everything about them that needs her today, ready to message or call.
// Nothing is written while the page is read (the alerts are worked out live each time); the only writes are the card's own buttons.

export const dynamic = "force-dynamic";

// Same day rule as the dashboard (UTC).
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export default async function CoachChecklistPage() {
  const view = await getViewContext("coach");
  if (!view) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <p className="text-muted-foreground text-sm">Oturum bulunamadı.</p>
      </div>
    );
  }

  const today = todayISO();
  let data: ChecklistData = { cards: [], doneToday: [], hidden: [], degraded: true };
  try {
    data = await fetchChecklist(await createClient(), view.effectiveUserId, today);
  } catch (e) {
    // Shown as "could not read" below, never as an empty "nothing to do".
    console.error("[CoachChecklistPage] fetchChecklist failed", e);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <ChecklistClient initial={data} today={today} canEdit={!view.isImpersonating} />
    </div>
  );
}
