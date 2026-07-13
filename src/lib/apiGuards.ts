// Input validation and per-user rate limiting shared by the AI API routes.
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Returns the trimmed message, or null if missing/empty/too long. */
export function validateMessage(value: unknown, maxLen = 4000): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

/**
 * Fixed-window per-user rate limit backed by the check_rate_limit Postgres
 * function (security definer; keys off auth.uid()). Fails open on RPC errors so
 * a limiter outage never blocks legitimate users.
 */
export async function enforceRateLimit(
  supabase: SupabaseClient,
  route: string,
  max: number,
  windowSeconds: number
): Promise<boolean> {
  const { data, error } = await supabase.rpc("check_rate_limit", {
    p_route: route,
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("rate limit check failed:", error.message);
    return true;
  }
  return data === true;
}
