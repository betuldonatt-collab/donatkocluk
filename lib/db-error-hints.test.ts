import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));

import { GENERIC_DB_ERROR, dbError, withDbHints } from "./errors";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("dbError", () => {
  it("still throws the one generic message", () => {
    expect(dbError({ code: "P0001", message: "Only the assigning coach can change ..." }).message).toBe(GENERIC_DB_ERROR);
    expect(dbError(new Error("boom")).message).toBe(GENERIC_DB_ERROR);
    expect(dbError(null).message).toBe(GENERIC_DB_ERROR);
  });

  it("keeps the SQLSTATE and the step on the error, but never the database's own text", () => {
    const e = dbError({ code: "42501", message: 'permission denied for table "student_tasks"', details: "secret" }, "görevi kaydetme") as Error & {
      dbCode?: string;
      dbStep?: string;
    };
    expect(e.dbCode).toBe("42501");
    expect(e.dbStep).toBe("görevi kaydetme");
    expect(JSON.stringify(e)).not.toContain("student_tasks");
    expect(withDbHints(e)).not.toContain("permission denied");
  });

  it("forwards only something shaped like a SQLSTATE (five letters / digits)", () => {
    expect((dbError({ code: "PGRST116" }) as Error & { dbCode?: string }).dbCode).toBeUndefined(); // PostgREST's own code is longer: not forwarded
    expect((dbError({ code: "drop table x" }) as Error & { dbCode?: string }).dbCode).toBeUndefined();
    expect((dbError({ code: "23505" }) as Error & { dbCode?: string }).dbCode).toBe("23505");
  });
});

describe("withDbHints", () => {
  it("adds the code and the step to the generic text, so a student's screenshot says what failed", () => {
    expect(withDbHints(dbError({ code: "P0001" }, "video işareti"))).toBe(`${GENERIC_DB_ERROR} (hata kodu: P0001 · video işareti)`);
    expect(withDbHints(dbError({ code: "P0001" }))).toBe(`${GENERIC_DB_ERROR} (hata kodu: P0001)`);
    expect(withDbHints(dbError({ message: "no code" }, "konu istatistiği"))).toBe(`${GENERIC_DB_ERROR} (konu istatistiği)`);
  });

  it("leaves the generic text alone when there is nothing to add, and never touches our own Turkish messages", () => {
    expect(withDbHints(dbError({ message: "no code" }))).toBe(GENERIC_DB_ERROR);
    expect(withDbHints(new Error("Koç tarafından atanan toplam soru sayısı değiştirilemez."))).toBe("Koç tarafından atanan toplam soru sayısı değiştirilemez.");
  });
});
