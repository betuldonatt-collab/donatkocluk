// The fast way through the proxy for an ordinary panel request.
//
// The proxy runs near the visitor while the database and auth server are far away, so getUser() plus a profile read cost about half a
// second on every page. getClaims() instead checks the signature of the person's own access token here (this project signs with an
// asymmetric key, so only the public key is needed, and it is cached), and the role is remembered for a few minutes.
//
// This can only ever answer "yes, let them in". Every other answer -- no token, a bad one, another role, any error -- makes the proxy go
// on exactly as before (getUser(), a fresh profile read), so nobody is redirected or signed out on the strength of this check or of the
// remembered role. It is also not what protects the data: each panel's layout and page still ask the auth server (requireViewContext), and
// the database has row-level security.

import type { SupabaseClient } from "@supabase/supabase-js";

const ROLE_MEMORY_MS = 5 * 60 * 1000;
const ROLE_MEMORY_MAX = 2000;

const roles = new Map<string, { role: string; until: number }>();

export function forgetRememberedRoles() {
  roles.clear();
}

// An admin previews the coach panel (lib/impersonation.ts getViewContext has the same rule).
function mayOpen(role: string | undefined, routeRole: string): boolean {
  return role === routeRole || (routeRole === "coach" && role === "admin");
}

export async function passesQuickCheck(supabase: SupabaseClient, routeRole: string): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (!userId) return false;

    const known = roles.get(userId);
    if (known && known.until > Date.now() && mayOpen(known.role, routeRole)) return true;

    const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
    const role = profile?.role as string | undefined;
    if (!role || !mayOpen(role, routeRole)) return false;

    if (roles.size >= ROLE_MEMORY_MAX) roles.clear();
    roles.set(userId, { role, until: Date.now() + ROLE_MEMORY_MS });
    return true;
  } catch {
    return false;
  }
}
