import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client for admin dashboard reads/writes.
 * Never import from a Client Component — bypasses RLS by design; gate with requireAdmin().
 */
let client: SupabaseClient | undefined;

export function getSupabaseAdmin(): SupabaseClient {
  if (client) return client;

  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error(
      "Missing Supabase Admin credentials. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Default backend for list/detail queries. Auth can still use Firebase session. */
export function useSupabaseData(): boolean {
  const flag = (process.env.ADMIN_DATA_BACKEND ?? "supabase").trim().toLowerCase();
  return flag !== "firebase";
}
