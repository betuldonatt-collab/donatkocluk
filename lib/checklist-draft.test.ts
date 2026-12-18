import { describe, expect, it } from "vitest";

import type { ChecklistCard, ChecklistReason } from "./checklist-cards";
import { buildCardDraft } from "./checklist-draft";

const reason = (over: Partial<ChecklistReason> = {}): ChecklistReason => ({ kind: "inactive", label: "Aktif değil", detail: "x", ...over });
const card = (over: Partial<ChecklistCard["student"]> = {}): ChecklistCard => ({
  student: {
    id: "s",
    full_name: "Ayşe Yılmaz",
    phone: "0543 204 66 83",
    parents: [{ name: "Eda Hn", phone: "0532 111 22 33" }],
    ...over,
  },
  reasons: [],
  weekCompletionPct: null,
  todayTasks: [],
});

describe("buildCardDraft", () => {
  it("a student message goes to the student's number, with the draft already written in the WhatsApp link", () => {
    const d = buildCardDraft(card(), reason(), 0);
    expect(d.recipient).toBe("student");
    expect(d.recipientLabel).toBe("Öğrenci");
    expect(d.phoneDisplay).toBe("0543 204 66 83");
    expect(d.text).toContain("Ayşe");
    expect(d.whatsappHref).toBe(`https://wa.me/905432046683?text=${encodeURIComponent(d.text)}`);
    expect(d.telHref).toBe("tel:+905432046683");
  });

  it("the report card goes to the parent's number, greeting the parent by name", () => {
    const d = buildCardDraft(card(), reason({ kind: "reportCard", cycles: [2] }), 0);
    expect(d.recipient).toBe("parent");
    expect(d.recipientLabel).toBe("Eda Hn (veli)");
    expect(d.phoneDisplay).toBe("0532 111 22 33");
    expect(d.text).toMatch(/^Eda Hn merhabalar/);
    expect(d.whatsappHref).toContain("https://wa.me/905321112233");
  });

  it("the coach's own edit replaces the template and goes into the link", () => {
    const d = buildCardDraft(card(), reason(), 0, "Kendi yazdığım mesaj");
    expect(d.text).toBe("Kendi yazdığım mesaj");
    expect(d.whatsappHref).toBe(`https://wa.me/905432046683?text=${encodeURIComponent("Kendi yazdığım mesaj")}`);
  });

  it("an edit the coach emptied stays empty (it is not replaced by the template again)", () => {
    expect(buildCardDraft(card(), reason(), 0, "").text).toBe("");
  });

  it("no number on file: no WhatsApp or call button, and the number is blank", () => {
    const d = buildCardDraft(card({ phone: null }), reason(), 0);
    expect(d.whatsappHref).toBeNull();
    expect(d.telHref).toBeNull();
    expect(d.phoneDisplay).toBe("");
    const parent = buildCardDraft(card({ parents: [{ name: null, phone: "yok" }] }), reason({ kind: "reportCard" }), 0);
    expect(parent.whatsappHref).toBeNull();
    expect(parent.recipientLabel).toBe("Veli");
    const noParent = buildCardDraft(card({ parents: [] }), reason({ kind: "reportCard" }), 0);
    expect(noParent.whatsappHref).toBeNull();
    expect(noParent.text).toMatch(/^Merhabalar/);
  });

  it("with two parents the coach picks whose message it is: name, number and greeting follow", () => {
    const two = card({
      parents: [
        { name: "Eda Yılmaz", phone: "905321112233" },
        { name: "Ahmet Yılmaz", phone: "905333334455" },
      ],
    });
    const first = buildCardDraft(two, reason({ kind: "reportCard" }), 0, undefined, 0);
    const second = buildCardDraft(two, reason({ kind: "reportCard" }), 0, undefined, 1);
    expect(first.recipientLabel).toBe("Eda Yılmaz (veli)");
    expect(first.whatsappHref).toContain("wa.me/905321112233");
    expect(second.recipientLabel).toBe("Ahmet Yılmaz (veli)");
    expect(second.whatsappHref).toContain("wa.me/905333334455");
    expect(second.text).toMatch(/^Ahmet Yılmaz merhabalar/);
    // a parent that does not exist falls back to the first
    expect(buildCardDraft(two, reason({ kind: "reportCard" }), 0, undefined, 5).recipientLabel).toBe("Eda Yılmaz (veli)");
  });

  it("another wording of the same situation changes the text", () => {
    expect(buildCardDraft(card(), reason(), 0).text).not.toBe(buildCardDraft(card(), reason(), 1).text);
  });
});
