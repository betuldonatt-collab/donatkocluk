import * as Sentry from "@sentry/nextjs";

// Security Hardening (Group 5 -- Error Sanitization): a raw Postgres/
// PostgREST error can carry constraint names, column names, or other
// schema internals that have no business reaching the client. Every
// server action that used to do `if (error) throw new Error(error.message)`
// now does `if (error) throw dbError(error)` instead -- the real error
// still gets logged (stderr, with a stack trace that identifies which
// action threw it) and reported to Sentry, but the client only ever sees
// this one generic, friendly message.
export const GENERIC_DB_ERROR = "Beklenmeyen bir hata oluştu, lütfen tekrar deneyin.";

// The error a caller throws carries two harmless hints beside the generic message: the Postgres / PostgREST SQLSTATE `code` ("P0001" a
// trigger refused the write, "42501" a policy, "23505" a duplicate, ...) and the `step` that failed. They never reach the client by
// themselves (the message stays generic); a handler that WANTS to help diagnose a report adds them with withDbHints().
export type DbHintedError = Error & { dbCode?: string; dbStep?: string };

export function dbError(error: unknown, step?: string): Error {
  console.error("[db error]", step ?? "", error);
  Sentry.captureException(error);
  const hinted: DbHintedError = new Error(GENERIC_DB_ERROR);
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
  // a SQLSTATE is five characters of letters and digits: never forward anything else
  if (/^[0-9A-Z]{5}$/.test(code)) hinted.dbCode = code;
  if (step) hinted.dbStep = step;
  return hinted;
}

// The message a student may see for a failed save: the generic text, plus the error code and the step when the database reported them --
// "Beklenmeyen bir hata oluştu, lütfen tekrar deneyin. (hata kodu: P0001 · kayıt)" -- so a screenshot of it says what failed. Any message
// that is not the generic one (our own Turkish validation texts) is returned untouched.
export function withDbHints(e: Error): string {
  const hinted = e as DbHintedError;
  if (e.message !== GENERIC_DB_ERROR || (!hinted.dbCode && !hinted.dbStep)) return e.message;
  const parts = [hinted.dbCode ? `hata kodu: ${hinted.dbCode}` : null, hinted.dbStep ?? null].filter(Boolean);
  return `${e.message} (${parts.join(" · ")})`;
}
