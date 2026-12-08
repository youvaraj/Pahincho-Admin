import "server-only";

import { getSupabaseAdmin } from "./supabaseAdmin";

export const SUPPORT_MESSAGE_TYPES = [
  "general",
  "bug",
  "suggestion",
  "account",
] as const;

export const SUPPORT_MESSAGE_STATUSES = ["new", "read", "closed"] as const;

export type SupportMessageType = (typeof SUPPORT_MESSAGE_TYPES)[number];
export type SupportMessageStatus = (typeof SUPPORT_MESSAGE_STATUSES)[number];

export const SUPPORT_TYPE_LABELS: Record<SupportMessageType, string> = {
  general: "General",
  bug: "Bug",
  suggestion: "Suggestion",
  account: "Account",
};

export const SUPPORT_STATUS_LABELS: Record<SupportMessageStatus, string> = {
  new: "New",
  read: "Read",
  closed: "Closed",
};

export type SupportMessageRow = {
  id: string;
  createdAt: string | null;
  userId: string | null;
  email: string | null;
  displayName: string | null;
  type: SupportMessageType;
  message: string;
  appVersion: string | null;
  build: string | null;
  platform: string | null;
  status: SupportMessageStatus;
};

export function isSupportMessageType(value: unknown): value is SupportMessageType {
  return (
    typeof value === "string" &&
    (SUPPORT_MESSAGE_TYPES as readonly string[]).includes(value)
  );
}

export function isSupportMessageStatus(
  value: unknown,
): value is SupportMessageStatus {
  return (
    typeof value === "string" &&
    (SUPPORT_MESSAGE_STATUSES as readonly string[]).includes(value)
  );
}

function mapRow(row: Record<string, unknown>): SupportMessageRow {
  const type = isSupportMessageType(row.type) ? row.type : "general";
  const status = isSupportMessageStatus(row.status) ? row.status : "new";
  const created =
    typeof row.created_at === "string" && row.created_at
      ? new Date(row.created_at)
      : null;
  return {
    id: String(row.id),
    createdAt:
      created && !Number.isNaN(created.getTime()) ? created.toISOString() : null,
    userId: row.user_id ? String(row.user_id) : null,
    email: typeof row.email === "string" && row.email.trim() ? row.email.trim() : null,
    displayName:
      typeof row.display_name === "string" && row.display_name.trim()
        ? row.display_name.trim()
        : null,
    type,
    message: typeof row.message === "string" ? row.message : "",
    appVersion:
      typeof row.app_version === "string" && row.app_version.trim()
        ? row.app_version.trim()
        : null,
    build: typeof row.build === "string" && row.build.trim() ? row.build.trim() : null,
    platform:
      typeof row.platform === "string" && row.platform.trim()
        ? row.platform.trim()
        : null,
    status,
  };
}

export type SupportMessageFilter = {
  status?: SupportMessageStatus | "all";
  type?: SupportMessageType | "all";
  q?: string;
  limit?: number;
  /** Default newest-first (`false`). */
  ascending?: boolean;
};

/** Inbox for in-app Contact us (`support_messages`). */
export async function listSupportMessages(
  filter: SupportMessageFilter = {},
): Promise<SupportMessageRow[]> {
  const sb = getSupabaseAdmin();
  const limit = filter.limit ?? 100;
  let q = sb
    .from("support_messages")
    .select(
      "id, created_at, user_id, email, display_name, type, message, app_version, build, platform, status",
    )
    .order("created_at", { ascending: filter.ascending === true })
    .limit(limit);

  if (filter.status && filter.status !== "all") {
    q = q.eq("status", filter.status);
  }
  if (filter.type && filter.type !== "all") {
    q = q.eq("type", filter.type);
  }

  const term = filter.q?.trim();
  if (term) {
    // Escape commas / wildcards for PostgREST or() filter.
    const safe = term.replace(/[%_,]/g, "").replace(/"/g, "");
    if (safe) {
      const clauses = [
        `email.ilike.%${safe}%`,
        `display_name.ilike.%${safe}%`,
        `message.ilike.%${safe}%`,
      ];
      // Exact user id match when the query looks like a UUID.
      if (
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          safe,
        )
      ) {
        clauses.push(`user_id.eq.${safe}`);
      }
      q = q.or(clauses.join(","));
    }
  }

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => mapRow(row as Record<string, unknown>));
}

export async function countSupportMessages(
  filter: Pick<SupportMessageFilter, "status" | "type"> = {},
): Promise<number> {
  const sb = getSupabaseAdmin();
  let q = sb.from("support_messages").select("*", { count: "exact", head: true });
  if (filter.status && filter.status !== "all") {
    q = q.eq("status", filter.status);
  }
  if (filter.type && filter.type !== "all") {
    q = q.eq("type", filter.type);
  }
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function updateSupportMessageStatus(
  id: string,
  status: SupportMessageStatus,
): Promise<void> {
  const sb = getSupabaseAdmin();
  const { error } = await sb
    .from("support_messages")
    .update({ status })
    .eq("id", id);
  if (error) throw new Error(error.message);
}
