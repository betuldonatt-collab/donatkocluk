import type { ChecklistProfile, ParentContact } from "@/lib/checklist-cards";

// Puts together who the coach can write to or call for each student on the Check List.
//
// Two sources, and the login numbers win:
//  - the LOGIN numbers (public.coach_roster_contacts, migration 0143): the student's own number and one entry per parent account linked
//    to the student. Always filled in, since every account logs in with its number.
//  - the profile: profiles.phone and profiles.parent_name / parent_phone. Optional text typed in by the student or the coach; used only
//    where there is no login number (the function missing, or no parent account linked).

export type ProfileRow = {
  id: string;
  full_name: string | null;
  exam_type?: "YKS" | "LGS";
  is_active?: boolean | null;
  phone: string | null;
  parent_name: string | null;
  parent_phone: string | null;
};

// One row of coach_roster_contacts.
export type ContactRow = { student_id: string; kind: "student" | "parent"; full_name: string | null; phone: string | null };

const clean = (value: string | null | undefined) => (value && value.trim() !== "" ? value.trim() : null);

export function mergeContacts(profiles: ProfileRow[], contacts: ContactRow[]): ChecklistProfile[] {
  const byStudent = new Map<string, { student: ContactRow | null; parents: ContactRow[] }>();
  for (const c of contacts) {
    const entry = byStudent.get(c.student_id) ?? { student: null, parents: [] };
    if (c.kind === "student") entry.student = c;
    else entry.parents.push(c);
    byStudent.set(c.student_id, entry);
  }

  return profiles.map((p) => {
    const found = byStudent.get(p.id);
    const loginParents: ParentContact[] = (found?.parents ?? [])
      .map((c) => ({ name: clean(c.full_name), phone: clean(c.phone) }))
      // A parent account with neither a name nor a number tells the coach nothing.
      .filter((c) => c.name || c.phone);
    const typedParent: ParentContact | null = clean(p.parent_name) || clean(p.parent_phone) ? { name: clean(p.parent_name), phone: clean(p.parent_phone) } : null;
    return {
      id: p.id,
      full_name: p.full_name,
      exam_type: p.exam_type,
      is_active: p.is_active,
      phone: clean(found?.student?.phone) ?? clean(p.phone),
      parents: loginParents.length > 0 ? loginParents : typedParent ? [typedParent] : [],
    };
  });
}
