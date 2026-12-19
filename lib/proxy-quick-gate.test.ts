import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/middleware";
import { forgetRememberedRoles } from "@/lib/supabase/quick-gate";

// The proxy with the REAL @supabase/ssr and auth-js, against a fake Supabase server (a stubbed fetch), with real ES256 tokens: who gets
// through, who is redirected, and which calls go to the far-away server.

const URL_BASE = "https://abcdefgh.supabase.co";
const COOKIE = "sb-abcdefgh-auth-token";
const b64 = (data: ArrayBuffer | string) => Buffer.from(data as string).toString("base64url");

let keys: CryptoKeyPair;
let strangerKeys: CryptoKeyPair;
let jwk: JsonWebKey;

let role: string | null = "student";
let revoked = false;
let refresh: "ok" | "used" | "offline" = "ok";
let calls: string[] = [];

async function accessToken(expiresInSeconds: number, signer = keys) {
  const header = b64(JSON.stringify({ alg: "ES256", kid: "k1", typ: "JWT" }));
  const payload = b64(JSON.stringify({ sub: "u1", role: "authenticated", exp: Math.floor(Date.now() / 1000) + expiresInSeconds }));
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer.privateKey, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64(signature)}`;
}

async function sessionCookie(expiresInSeconds = 3600, signer = keys) {
  const session = {
    access_token: await accessToken(expiresInSeconds, signer),
    refresh_token: "r1",
    expires_in: expiresInSeconds,
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    token_type: "bearer",
    user: { id: "u1", aud: "authenticated" },
  };
  return `${COOKIE}=base64-${b64(JSON.stringify(session))}`;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function fakeSupabase(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  const headers = new Headers(init?.headers);
  calls.push(url.pathname.replace("/.well-known/jwks.json", "/jwks"));

  if (url.pathname.endsWith("/jwks.json")) return json({ keys: [jwk] });
  if (url.pathname === "/auth/v1/user") {
    if (revoked) return json({ code: 403, error_code: "session_not_found", msg: "Session not found" }, 403);
    const [header, payload, signature] = (headers.get("authorization") ?? "").replace("Bearer ", "").split(".");
    const real = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keys.publicKey,
      Buffer.from(signature ?? "", "base64url"),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    return real ? json({ id: "u1", aud: "authenticated" }) : json({ code: 401, msg: "invalid token" }, 401);
  }
  if (url.pathname === "/auth/v1/token") {
    if (refresh === "offline") throw new TypeError("fetch failed");
    if (refresh === "used") return json({ code: 400, error_code: "refresh_token_already_used", msg: "Already Used" }, 400);
    return json({ access_token: await accessToken(3600), refresh_token: "r2", expires_in: 3600, token_type: "bearer", user: { id: "u1" } });
  }
  if (url.pathname === "/rest/v1/profiles") {
    const row = role === null ? null : { role, is_active: true };
    return headers.get("accept")?.includes("vnd.pgrst.object") ? json(row) : json(row ? [row] : []);
  }
  return new Response(null, { status: 204 });
}

async function visit(path: string, cookie?: string) {
  const response = await updateSession(new NextRequest(`https://app.example.com${path}`, { headers: cookie ? { cookie } : {} }));
  const location = response.headers.get("location");
  return { response, to: location ? new URL(location).pathname : null };
}

beforeAll(async () => {
  const make = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  keys = await make();
  strangerKeys = await make();
  jwk = { ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "k1", alg: "ES256" } as JsonWebKey;
});

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_BASE;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  role = "student";
  revoked = false;
  refresh = "ok";
  calls = [];
  forgetRememberedRoles();
  vi.stubGlobal("fetch", fakeSupabase);
});

describe("an ordinary panel visit is answered without the auth server", () => {
  it("lets a signed-in student through, and the next page asks the server nothing at all", async () => {
    const cookie = await sessionCookie();
    expect((await visit("/student", cookie)).to).toBeNull();
    expect(calls).not.toContain("/auth/v1/user");

    calls = [];
    expect((await visit("/student/kaynak-takibi", cookie)).to).toBeNull();
    expect(calls).toEqual([]);
  });

  it.each([
    ["coach", "/coach/students"],
    ["admin", "/coach/dashboard"],
    ["admin", "/admin"],
    ["parent", "/parent/karne"],
  ])("lets %s open %s", async (who, path) => {
    role = who;
    expect((await visit(path, await sessionCookie())).to).toBeNull();
    expect(calls).not.toContain("/auth/v1/user");
  });
});

describe("nobody is signed out by it", () => {
  it("renews an expired token and keeps the person on the page with the new cookie", async () => {
    const { to, response } = await visit("/student", await sessionCookie(-60));
    expect(to).toBeNull();
    expect(calls).toContain("/auth/v1/token");
    const renewed = response.cookies.get(COOKIE)?.value ?? "";
    expect(renewed.startsWith("base64-")).toBe(true);
    expect(JSON.parse(Buffer.from(renewed.slice(7), "base64url").toString()).refresh_token).toBe("r2");
  });

  it.each(["used", "offline"] as const)("does not redirect when the renewal fails (%s)", async (mode) => {
    refresh = mode;
    expect((await visit("/student", await sessionCookie(-60))).to).toBeNull();
  }, 40_000);

  it("works as before if the public key cannot be fetched", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://nokeys.supabase.co";
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("jwks.json") ? Promise.resolve(json({ msg: "down" }, 500)) : fakeSupabase(input, init),
    );
    const cookie = (await sessionCookie()).replace("abcdefgh", "nokeys");
    expect((await visit("/student", cookie)).to).toBeNull();
    expect(calls).toContain("/auth/v1/user");
  }, 40_000);
});

describe("everything out of the ordinary goes the old way", () => {
  it("sends a student who opens the coach panel back to their own", async () => {
    expect((await visit("/coach/dashboard", await sessionCookie())).to).toBe("/student");
    expect(calls).toContain("/auth/v1/user");
  });

  it("never turns someone away on a remembered role: a changed role is read again", async () => {
    const cookie = await sessionCookie();
    await visit("/student", cookie);
    role = "parent";
    expect((await visit("/parent", cookie)).to).toBeNull();
  });

  it("does not trust a token signed by someone else", async () => {
    await visit("/student", await sessionCookie(3600, strangerKeys));
    expect(calls).toContain("/auth/v1/user");
  });

  it("still sends a visitor with no session away", async () => {
    expect((await visit("/student")).to).toBe("/");
  });

  it("asks the auth server on the sign-in page, so a revoked session cannot loop between the page and the panel", async () => {
    const cookie = await sessionCookie();
    expect((await visit("/login", cookie)).to).toBe("/student");
    revoked = true;
    expect((await visit("/login", cookie)).to).toBeNull();
  });
});
