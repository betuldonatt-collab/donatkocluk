import { describe, expect, it } from "vitest";

import { mergeContacts, type ContactRow, type ProfileRow } from "./checklist-contacts";

const profile = (over: Partial<ProfileRow> = {}): ProfileRow => ({
  id: "s1",
  full_name: "Ayşe Yılmaz",
  exam_type: "YKS",
  is_active: true,
  phone: null,
  parent_name: null,
  parent_phone: null,
  ...over,
});
const contact = (over: Partial<ContactRow> = {}): ContactRow => ({ student_id: "s1", kind: "student", full_name: "Ayşe Yılmaz", phone: "905432046683", ...over });

describe("mergeContacts", () => {
  it("the login number is the student's number, even when the profile has none (or another one)", () => {
    expect(mergeContacts([profile()], [contact()])[0].phone).toBe("905432046683");
    expect(mergeContacts([profile({ phone: "0555 000 00 00" })], [contact()])[0].phone).toBe("905432046683");
  });

  it("without a login number (function missing, or no account row) the profile's number is used, and blank means none", () => {
    expect(mergeContacts([profile({ phone: "0555 000 00 00" })], [])[0].phone).toBe("0555 000 00 00");
    expect(mergeContacts([profile({ phone: "  " })], [])[0].phone).toBeNull();
    expect(mergeContacts([profile()], [contact({ phone: null })])[0].phone).toBeNull();
  });

  it("every linked parent account is a parent, with its own name and login number", () => {
    const parents = mergeContacts(
      [profile()],
      [contact(), contact({ kind: "parent", full_name: "Eda Yılmaz", phone: "905321112233" }), contact({ kind: "parent", full_name: "Ahmet Yılmaz", phone: "905333334455" })],
    )[0].parents;
    expect(parents).toEqual([
      { name: "Eda Yılmaz", phone: "905321112233" },
      { name: "Ahmet Yılmaz", phone: "905333334455" },
    ]);
  });

  it("with no parent account linked, the parent typed into the profile is used; with neither there are no parents", () => {
    expect(mergeContacts([profile({ parent_name: "Eda Hn", parent_phone: "0532 111 22 33" })], [contact()])[0].parents).toEqual([
      { name: "Eda Hn", phone: "0532 111 22 33" },
    ]);
    expect(mergeContacts([profile({ parent_name: "Eda Hn" })], [])[0].parents).toEqual([{ name: "Eda Hn", phone: null }]);
    expect(mergeContacts([profile()], [contact()])[0].parents).toEqual([]);
  });

  it("linked parent accounts win over the typed parent (no duplicate of the same person)", () => {
    const parents = mergeContacts(
      [profile({ parent_name: "Eda Hn", parent_phone: "0532 111 22 33" })],
      [contact({ kind: "parent", full_name: "Eda Yılmaz", phone: "905321112233" })],
    )[0].parents;
    expect(parents).toEqual([{ name: "Eda Yılmaz", phone: "905321112233" }]);
  });

  it("a parent account with neither name nor number is left out", () => {
    expect(mergeContacts([profile()], [contact({ kind: "parent", full_name: null, phone: null })])[0].parents).toEqual([]);
  });

  it("contacts of one student never end up on another", () => {
    const merged = mergeContacts([profile({ id: "s1" }), profile({ id: "s2", full_name: "Mert" })], [contact({ student_id: "s2", phone: "905555550000" })]);
    expect(merged[0].phone).toBeNull();
    expect(merged[1].phone).toBe("905555550000");
  });

  it("keeps the rest of the profile as it was", () => {
    const merged = mergeContacts([profile({ exam_type: "LGS", is_active: false })], [])[0];
    expect(merged).toMatchObject({ id: "s1", full_name: "Ayşe Yılmaz", exam_type: "LGS", is_active: false });
  });
});
