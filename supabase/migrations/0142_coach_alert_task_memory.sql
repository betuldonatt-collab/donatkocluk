-- Coach checklist: remember a deleted alert item, and never create the same alert item twice on one day.
--
-- NOTE (2026-10-26): the plan this was written for -- the dashboard's alerts becoming items of the daily checklist (coach_tasks) -- was dropped
-- before it was deployed; the coach asked for a separate Check List page instead (app/coach/checklist, one card per student). The unique
-- index below is therefore unused, harmless (no row matches it). The table is NOT unused: the Check List keeps its "Gizle" (hidden for
-- good) and "Bugün halloldu" (done today) marks in coach_alert_dismissals, see lib/checklist-memory.ts. The text below describes the
-- original purpose.
--
-- The coach dashboard's alerts (inactive student, low last-week completion, exam awaiting analysis, report card draft, LGS tasks not done)
-- also land on the coach's daily checklist (public.coach_tasks) as source = 'automation' items titled "Aktif değil: <ad>", "Düşük
-- performans: <ad>", "Analiz bekliyor: <ad>", "Karne bekliyor: <ad>", "Eksik görevler: <ad>" (lib/coach-alert-tasks.ts). Two gaps:
--
--   1. Deleting such an item left nothing behind, so it was created again on the next render while its alert was still true. Now deleting
--      one writes a row to coach_alert_dismissals; while that row exists the app does not create the item again. The app removes the row
--      itself once the student's alert is no longer true, so the item can come back if the problem comes back later.
--   2. Two renders at the same moment (two tabs, two quick actions) could each see "no item yet" and both create it. The unique index
--      below lets exactly one of them in; the app ignores the duplicate-key answer of the other.
--
-- The index only covers the alert items themselves (their source and title pattern, not rolled-over copies, which are made from an item
-- and carry rolled_over_from), so no other checklist item is affected -- "Ara Görüşme", "Veli Görüşmesi", manual items. A coach's alert
-- item is unique per (coach, student, title) and per day it was CREATED (UTC), which is how often the app creates one.
--
-- Row-level security: a coach reads and writes only their own dismissals; an admin can do everything (same as coach_tasks).
-- Safe before or after the app deploy: until this exists the app behaves as before (a deleted item can come back; a rare double item is
-- possible). Idempotent.
-- Rollback: drop table public.coach_alert_dismissals; drop index public.coach_tasks_alert_item_once_per_day;
-- (Only duplicates of the same alert item made on the same day, if any exist, are removed when it runs; see the clean-up step below.)

create table if not exists public.coach_alert_dismissals (
  coach_id uuid not null references public.profiles (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  dismissed_at timestamptz not null default now(),
  primary key (coach_id, student_id, title)
);

alter table public.coach_alert_dismissals enable row level security;

-- select, insert, update, delete: the app upserts into this table, and an upsert needs UPDATE too.
grant select, insert, update, delete on public.coach_alert_dismissals to authenticated;

drop policy if exists "coach_alert_dismissals_coach_all" on public.coach_alert_dismissals;
create policy "coach_alert_dismissals_coach_all" on public.coach_alert_dismissals for all to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()));

drop policy if exists "coach_alert_dismissals_admin_all" on public.coach_alert_dismissals;
create policy "coach_alert_dismissals_admin_all" on public.coach_alert_dismissals for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create index if not exists coach_alert_dismissals_student_idx on public.coach_alert_dismissals (student_id);

-- The unique index below cannot be built while two alert items of the same coach, student, title and creation day exist (only possible if
-- the app ran before this migration and two renders raced). Keep one of each such group -- one the coach already handled, else the oldest --
-- and remove the others, so the migration cannot fail on them. Nothing else is touched: only source = 'automation' items of the five alert
-- titles, never rolled-over copies, never manual items.
with ranked as (
  select id,
         row_number() over (
           partition by coach_id, student_id, title, ((created_at at time zone 'UTC')::date)
           order by (status = 'pending'), created_at, id
         ) as rn
  from public.coach_tasks
  where source = 'automation'
    and rolled_over_from is null
    and student_id is not null
    and title ~ '^(Aktif değil|Düşük performans|Analiz bekliyor|Karne bekliyor|Eksik görevler): '
)
delete from public.coach_tasks where id in (select id from ranked where rn > 1);

create unique index if not exists coach_tasks_alert_item_once_per_day
  on public.coach_tasks (coach_id, student_id, title, ((created_at at time zone 'UTC')::date))
  where source = 'automation'
    and rolled_over_from is null
    and student_id is not null
    and title ~ '^(Aktif değil|Düşük performans|Analiz bekliyor|Karne bekliyor|Eksik görevler): ';

notify pgrst, 'reload schema';

-- Verification: expect both true.
select
  to_regclass('public.coach_alert_dismissals') is not null as dismissals_table,
  to_regclass('public.coach_tasks_alert_item_once_per_day') is not null as unique_index;
