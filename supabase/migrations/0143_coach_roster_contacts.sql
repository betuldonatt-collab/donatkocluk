-- Check List: let a coach read the LOGIN phone numbers of her own students and of the parent accounts linked to them.
--
-- Every student and parent account here logs in with a phone number (Supabase phone auth: the number lives in auth.users.phone). That is the
-- one number that is always filled in and right -- unlike profiles.phone / profiles.parent_phone, optional text a student typed (or not).
-- auth.users cannot be read through PostgREST, so the Check List's "WhatsApp'ta aç" / "Ara" buttons had no good number to use.
--
-- This function hands out exactly that, and nothing else:
--   * only for the student ids passed in that are on the CALLER's roster (public.coach_students.coach_id = the caller), or any student for an
--     admin (who already sees every phone number in the admin panel);
--   * for each such student: the student's own login phone, and for each parent account linked in public.parent_students: that parent's name
--     and login phone. No e-mail, no ids of the parents, no other column of auth.users.
--   * SECURITY DEFINER because it must read auth.users; search_path is emptied and every name is schema-qualified; callable by signed-in
--     users only (not anon).
--
-- Safe before or after the app deploy: until this exists the Check List falls back to profiles.phone / parent_phone (what it did before).
-- Idempotent. Rollback: drop function public.coach_roster_contacts(uuid[]);

create or replace function public.coach_roster_contacts(p_student_ids uuid[])
returns table (student_id uuid, kind text, full_name text, phone text)
language sql
security definer
set search_path = ''
stable
as $$
  select p.id, 'student'::text, p.full_name, u.phone::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = any (p_student_ids)
    and (
      public.is_admin()
      or exists (
        select 1 from public.coach_students cs
        where cs.coach_id = (select auth.uid()) and cs.student_id = p.id
      )
    )
  union all
  select ps.student_id, 'parent'::text, pp.full_name, u.phone::text
  from public.parent_students ps
  join public.profiles pp on pp.id = ps.parent_id
  join auth.users u on u.id = ps.parent_id
  where ps.student_id = any (p_student_ids)
    and (
      public.is_admin()
      or exists (
        select 1 from public.coach_students cs
        where cs.coach_id = (select auth.uid()) and cs.student_id = ps.student_id
      )
    );
$$;

revoke all on function public.coach_roster_contacts(uuid[]) from public;
revoke all on function public.coach_roster_contacts(uuid[]) from anon;
grant execute on function public.coach_roster_contacts(uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- Verification: expect both true (the function exists; signed-out visitors cannot run it).
select
  to_regprocedure('public.coach_roster_contacts(uuid[])') is not null as contacts_function,
  not has_function_privilege('anon', 'public.coach_roster_contacts(uuid[])', 'execute') as anon_blocked;
