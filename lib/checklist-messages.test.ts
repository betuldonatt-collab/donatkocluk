import { describe, expect, it } from "vitest";

import { draftMessage, firstName, recipientFor, startingVariant, variantCount, type MessageFacts, type MessageReason } from "./checklist-messages";

const REASONS: MessageReason[] = ["inactive", "unmarked", "missingTasks", "analysis", "lowPerformance", "reportCard"];
const facts: MessageFacts = {
  studentName: "Ayşe Nur Yılmaz",
  parentName: "Eda Hn",
  items: ["TYT Deneme 3", "TYT Deneme 4"],
  count: 3,
  subjects: ["Matematik", "Fen Bilimleri"],
  completionPct: 41.6,
};
const allVariants = (reason: MessageReason, f = facts) => Array.from({ length: variantCount(reason) }, (_, v) => draftMessage(reason, f, v));

describe("firstName", () => {
  it("addresses the student by first name, with a fallback", () => {
    expect(firstName("Ayşe Nur Yılmaz")).toBe("Ayşe");
    expect(firstName("  Mert  ")).toBe("Mert");
    expect(firstName(null)).toBe("Öğrencim");
    expect(firstName("", "Öğrencimiz")).toBe("Öğrencimiz");
  });
});

describe("draftMessage: plenty of wordings, all filled in", () => {
  it("every situation has several wordings (the coach can cycle through them), all different", () => {
    for (const reason of REASONS) {
      const texts = allVariants(reason);
      expect(texts.length, reason).toBeGreaterThanOrEqual(reason === "reportCard" ? 3 : 5);
      expect(new Set(texts).size, reason).toBe(texts.length);
    }
  });

  it("no wording leaves a placeholder or 'undefined' behind, with full facts or with almost none", () => {
    // (a card only has the "analiz" situation when there is an exam, so the exam title is always there)
    const bare = { studentName: null, parentName: null, items: ["TYT Deneme"] };
    for (const reason of REASONS) {
      for (const f of [facts, bare]) {
        for (const text of allVariants(reason, f)) {
          expect(text, reason).not.toMatch(/undefined|null|NaN|\$\{|\(\)|\s{2,}/);
          expect(text.length, reason).toBeGreaterThan(20);
        }
      }
    }
  });

  it("sounds like a person, not like a form letter or a bot", () => {
    const STIFF = [/yardımcı olabileceğim/i, /hatırlatmak isteriz/i, /sayın/i, /rica ederiz/i, /bilgilerinize/i, /—/, /!!/, /umarım/i, /değerli/i];
    for (const reason of REASONS) {
      for (const text of allVariants(reason)) {
        for (const pattern of STIFF) expect(text, `${reason}: ${pattern}`).not.toMatch(pattern);
      }
    }
  });

  it("every wording for the student's own work stays short: a message, not a letter", () => {
    for (const reason of REASONS.filter((r) => r !== "reportCard")) {
      for (const text of allVariants(reason)) {
        expect(text.length, `${reason}: ${text}`).toBeLessThan(230);
        expect(text.split("\n")).toHaveLength(1);
      }
    }
  });

  it("names the student by first name; exams awaiting analysis are listed", () => {
    for (const text of allVariants("unmarked")) {
      expect(text).toContain("Ayşe");
      expect(text).not.toContain("Yılmaz");
    }
    for (const text of allVariants("analysis")) expect(text).toContain("TYT Deneme 3, TYT Deneme 4");
  });
});

describe("tasks are counted, not listed", () => {
  it("every wording gives the number and none lists a task title", () => {
    for (const reason of ["unmarked", "missingTasks"] as const) {
      for (const text of allVariants(reason, { ...facts, items: ["Fen testi 20 soru", "Paragraf 20 soru"] })) {
        expect(text, text).toContain("3 görev");
        expect(text, text).not.toContain("Fen testi 20 soru");
      }
    }
  });

  it("several wordings name the subjects, several ask how the week went", () => {
    for (const reason of ["unmarked", "missingTasks"] as const) {
      const texts = allVariants(reason);
      expect(texts.filter((t) => t.includes("Matematik ve Fen Bilimleri")).length, reason).toBeGreaterThanOrEqual(3);
      expect(texts.filter((t) => t.includes("nasıl geçti") || t.includes("nasıl gidiyor")).length, reason).toBeGreaterThanOrEqual(2);
      expect(texts.some((t) => t.includes("bu hafta Matematik ve Fen Bilimleri derslerin yoğun muydu")), reason).toBe(true);
    }
  });

  it("subjects read naturally for one, three or none", () => {
    const one = allVariants("missingTasks", { ...facts, subjects: ["Matematik"] }).join("\n");
    expect(one).toContain("(Matematik)");
    expect(one).toContain("Matematik tarafında 3 görevin eksik");
    const three = allVariants("missingTasks", { ...facts, subjects: ["Matematik", "Fen Bilimleri", "Türkçe"] }).join("\n");
    expect(three).toContain("(Matematik, Fen Bilimleri ve Türkçe)");
    const none = allVariants("missingTasks", { ...facts, subjects: [] }).join("\n");
    expect(none).not.toMatch(/\(\)|tarafında 3|undefined/);
    expect(none).toContain("bu hafta derslerin yoğun muydu");
  });

  it("without a count it still reads right", () => {
    for (const text of allVariants("unmarked", { ...facts, count: undefined })) {
      expect(text).toContain("görevlerin");
      expect(text).not.toMatch(/undefined|NaN/);
    }
  });

  it("long lists of exams are shortened", () => {
    const many = { ...facts, items: ["1", "2", "3", "4", "5", "6", "7"] };
    for (const text of allVariants("analysis", many)) expect(text).toContain("ve 2 tane daha");
  });
});

describe("other situations", () => {
  it("writes the completion as a rounded percentage", () => {
    for (const text of allVariants("lowPerformance")) expect(text).toContain("%42");
  });

  it("the report card greets the parent by the name on file, or plainly when there is none", () => {
    for (const text of allVariants("reportCard")) expect(text).toMatch(/^Eda Hn merhabalar/);
    for (const text of allVariants("reportCard", { ...facts, parentName: null })) expect(text).toMatch(/^Merhabalar/);
    for (const text of allVariants("reportCard", { ...facts, parentName: "  " })) expect(text).toMatch(/^Merhabalar/);
  });

  it("the report card is the only message to the parent", () => {
    expect(REASONS.filter((r) => recipientFor(r) === "parent")).toEqual(["reportCard"]);
  });
});

describe("Turkish endings", () => {
  it("never attaches a case ending to the name (which ending is right depends on vowel harmony)", () => {
    for (const reason of REASONS) {
      for (const text of allVariants(reason)) expect(text, reason).not.toMatch(/Ayşe['’]/);
    }
  });
});

describe("choosing a wording", () => {
  it("the index wraps around and accepts negative numbers", () => {
    expect(draftMessage("inactive", facts, variantCount("inactive"))).toBe(draftMessage("inactive", facts, 0));
    expect(draftMessage("inactive", facts, -1)).toBe(draftMessage("inactive", facts, variantCount("inactive") - 1));
  });

  it("the starting wording is stable for a student on a day and differs between students", () => {
    expect(startingVariant("s1", "2026-10-26")).toBe(startingVariant("s1", "2026-10-26"));
    const variants = new Set(["a", "b", "c", "d", "e", "f"].map((id) => startingVariant(id, "2026-10-26")));
    expect(variants.size).toBeGreaterThan(1);
  });
});
