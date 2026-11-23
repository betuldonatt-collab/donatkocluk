import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The student's "izlendi" tick on a video of a coach-assigned task writes {"watched": ...} into video_links. The database guard
// (prevent_student_task_core_tampering) refused ANY change of video_links on such a task, so the tick failed with "Beklenmeyen bir hata
// oluştu". Migration 0144 makes the guard compare video_links WITHOUT the watched flag. These tests pin both halves: what the app writes,
// and what the migration allows.

const TASK = "22222222-2222-4222-8222-222222222222";
let stored: { url: string; title: string | null; watched?: boolean }[] = [];
let updatePayload: Record<string, unknown> | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => {
      let op: "select" | "update" = "select";
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.update = (p: Record<string, unknown>) => ((op = "update"), (updatePayload = p), b);
      b.eq = () => b;
      b.maybeSingle = async () => ({ data: { student_id: "u1", video_links: stored }, error: null });
      b.single = async () => ({ data: { id: TASK, video_links: updatePayload?.video_links }, error: null });
      b.then = (resolve: (v: unknown) => unknown) => resolve({ data: op === "update" ? [{ id: TASK }] : null, error: null });
      return b;
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/impersonation", () => ({ assertNotImpersonating: async () => {}, getViewContext: async () => null }));
vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));

import { setVideoLinkWatched } from "@/app/student/actions";

// what the database function video_links_core() computes, in JS: every element without its "watched" key
const core = (links: unknown[]) => links.map((l) => (l && typeof l === "object" && !Array.isArray(l) ? Object.fromEntries(Object.entries(l as object).filter(([k]) => k !== "watched")) : l));

beforeEach(() => {
  stored = [
    { url: "https://a.example/1", title: "Konu anlatımı 1" },
    { url: "https://a.example/2", title: null, watched: false },
  ];
  updatePayload = null;
});

describe("what the app writes when a student ticks a video", () => {
  it("changes only the watched flag of that one video: the core video list (urls, titles, order) is identical before and after", async () => {
    const r = await setVideoLinkWatched(TASK, "https://a.example/1", true);
    expect(r.ok).toBe(true);
    const written = updatePayload?.video_links as typeof stored;
    expect(written.find((l) => l.url === "https://a.example/1")?.watched).toBe(true);
    expect(written.find((l) => l.url === "https://a.example/2")?.watched).toBe(false);
    expect(core(written)).toEqual(core(stored)); // exactly what the migration's guard will compare
    // and it writes nothing else of the task
    expect(Object.keys(updatePayload ?? {}).sort()).toEqual(["updated_at", "video_links"]);
  });

  it("un-ticking is the same kind of change", async () => {
    stored = [{ url: "https://a.example/1", title: null, watched: true }];
    await setVideoLinkWatched(TASK, "https://a.example/1", false);
    expect(core(updatePayload?.video_links as unknown[])).toEqual(core(stored));
  });
});

describe("migration 0144", () => {
  const sql = readFileSync("supabase/migrations/0144_video_watched_allowed_for_students.sql", "utf8");

  it("adds a helper that drops only the watched key (objects only, order kept, empty array when there is none)", () => {
    expect(sql).toMatch(/create or replace function public\.video_links_core\(links jsonb\)/);
    expect(sql).toContain("elem - 'watched'");
    expect(sql).toContain("order by ord");
    expect(sql).toContain("jsonb_typeof(elem) = 'object'");
    expect(sql).toContain("'[]'::jsonb");
    expect(sql).toMatch(/immutable/);
  });

  it("patches the live guard in place, replacing exactly the video_links comparison, and aborts untouched when it is not found", () => {
    expect(sql).toContain("pg_get_functiondef('public.prevent_student_task_core_tampering()'::regprocedure)");
    expect(sql).toContain("'new.video_links is distinct from old.video_links'");
    expect(sql).toContain("'public.video_links_core(new.video_links) is distinct from public.video_links_core(old.video_links)'");
    expect(sql).toMatch(/raise exception 'Unexpected prevent_student_task_core_tampering definition/);
  });

  it("is idempotent and does not touch any other rule of the guard (it never rewrites the function body by hand)", () => {
    expect(sql).toContain("already ignores the watched flag; left as is");
    expect(sql).not.toMatch(/create or replace function public\.prevent_student_task_core_tampering/);
  });

  it("opens no door: video_links is still compared, only its watched flag is ignored", () => {
    // the comparison stays, wrapped; nothing removes it
    expect(sql).not.toMatch(/video_links is not distinct/);
    expect(core([{ url: "a" }])).not.toEqual(core([{ url: "b" }]));
    expect(core([{ url: "a" }, { url: "b" }])).not.toEqual(core([{ url: "b" }, { url: "a" }]));
    expect(core([{ url: "a" }])).not.toEqual(core([]));
    expect(core([{ url: "a", watched: true }])).toEqual(core([{ url: "a", watched: false }]));
  });

  it("reloads the schema cache and ends with a verification query", () => {
    expect(sql).toContain("notify pgrst, 'reload schema'");
    expect(sql).toContain("trigger_ignores_watched");
  });
});
