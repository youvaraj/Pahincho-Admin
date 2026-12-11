import "server-only";

import { getSupabaseAdmin } from "./supabaseAdmin";

export const REPORT_STATUSES = ["new", "reviewed", "closed"] as const;
export const REPORT_REASONS = [
  "spam",
  "harassment",
  "scam",
  "inappropriate",
  "other",
] as const;
export const BLOCK_EVENT_ACTIONS = ["block", "unblock", "block_and_report"] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type ReportReason = (typeof REPORT_REASONS)[number];
export type BlockEventAction = (typeof BLOCK_EVENT_ACTIONS)[number];

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  new: "New",
  reviewed: "Reviewed",
  closed: "Closed",
};

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam",
  harassment: "Harassment",
  scam: "Scam",
  inappropriate: "Inappropriate",
  other: "Other",
};

export const BLOCK_EVENT_LABELS: Record<BlockEventAction, string> = {
  block: "Block",
  unblock: "Unblock",
  block_and_report: "Block and report",
};

export type UserReportRow = {
  id: string;
  createdAt: string | null;
  reporterId: string | null;
  reportedId: string | null;
  reporterName: string | null;
  reporterEmail: string | null;
  reportedName: string | null;
  reportedEmail: string | null;
  conversationId: string | null;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  reportsAgainst: number;
  blockActive: boolean;
  reportedAccountStatus: string;
};

export const ACCOUNT_STATUSES = ["active", "suspended", "banned"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export function isAccountStatus(value: unknown): value is AccountStatus {
  return typeof value === "string" && (ACCOUNT_STATUSES as readonly string[]).includes(value);
}

export type BlockedUserRow = {
  blockerId: string;
  blockedId: string;
  blockerName: string | null;
  blockerEmail: string | null;
  blockedName: string | null;
  blockedEmail: string | null;
  createdAt: string | null;
};

export type BlockEventRow = {
  id: string;
  createdAt: string | null;
  blockerId: string | null;
  blockedId: string | null;
  blockerName: string | null;
  blockerEmail: string | null;
  blockedName: string | null;
  blockedEmail: string | null;
  action: BlockEventAction;
  conversationId: string | null;
  reason: string | null;
  details: string | null;
};

export function isReportStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && (REPORT_STATUSES as readonly string[]).includes(value);
}

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value);
}

function asIso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function cleanSearch(value: string): string {
  return value.replace(/[%_,.()]/g, " ").trim();
}

function mapReport(
  row: Record<string, unknown>,
): Omit<UserReportRow, "reportsAgainst" | "blockActive" | "reportedAccountStatus"> {
  return {
    id: String(row.id),
    createdAt: asIso(row.created_at),
    reporterId: asId(row.reporter_id),
    reportedId: asId(row.reported_id),
    reporterName: asText(row.reporter_name),
    reporterEmail: asText(row.reporter_email),
    reportedName: asText(row.reported_name),
    reportedEmail: asText(row.reported_email),
    conversationId: asId(row.conversation_id),
    reason: isReportReason(row.reason) ? row.reason : "other",
    details: asText(row.details),
    status: isReportStatus(row.status) ? row.status : "new",
  };
}

async function profileMap(ids: string[]): Promise<Map<string, { name: string | null; email: string | null }>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, { name: string | null; email: string | null }>();
  if (unique.length === 0) return map;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("profiles")
    .select("id, first_name, last_name, email")
    .in("id", unique);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    const name = [row.first_name, row.last_name]
      .map((part) => (typeof part === "string" ? part.trim() : ""))
      .filter(Boolean)
      .join(" ");
    map.set(String(row.id), {
      name: name || null,
      email: asText(row.email),
    });
  }
  return map;
}

async function accountStatusMap(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, string>();
  if (unique.length === 0) return map;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("profiles").select("id, account_status").in("id", unique);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    map.set(String(row.id), typeof row.account_status === "string" ? row.account_status : "active");
  }
  return map;
}

async function reportCounts(ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return counts;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("user_reports").select("reported_id").in("reported_id", unique);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    const id = asId(row.reported_id);
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

async function activeBlockKeys(pairs: { blockerId: string | null; reportedId: string | null }[]): Promise<Set<string>> {
  const keys = new Set<string>();
  const blockers = [...new Set(pairs.map((p) => p.blockerId).filter((id): id is string => !!id))];
  if (blockers.length === 0) return keys;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("blocked_users")
    .select("blocker_id, blocked_id")
    .in("blocker_id", blockers);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    if (row.blocker_id && row.blocked_id) {
      keys.add(`${row.blocker_id}:${row.blocked_id}`);
    }
  }
  return keys;
}

export async function listUserReports(filter: {
  status?: ReportStatus | "all";
  reason?: ReportReason | "all";
  q?: string;
  userId?: string;
  limit?: number;
} = {}): Promise<UserReportRow[]> {
  const sb = getSupabaseAdmin();
  let q = sb
    .from("user_reports")
    .select(
      "id, created_at, reporter_id, reported_id, reporter_name, reporter_email, reported_name, reported_email, conversation_id, reason, details, status",
    )
    .order("created_at", { ascending: false })
    .limit(filter.limit ?? 200);

  if (filter.status && filter.status !== "all") q = q.eq("status", filter.status);
  if (filter.reason && filter.reason !== "all") q = q.eq("reason", filter.reason);
  if (filter.userId) {
    q = q.or(`reporter_id.eq.${filter.userId},reported_id.eq.${filter.userId}`);
  }
  const term = cleanSearch(filter.q ?? "");
  if (term) {
    q = q.or(
      [
        `reporter_name.ilike.%${term}%`,
        `reported_name.ilike.%${term}%`,
        `reporter_email.ilike.%${term}%`,
        `reported_email.ilike.%${term}%`,
        `details.ilike.%${term}%`,
        `reason.ilike.%${term}%`,
      ].join(","),
    );
  }

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Record<string, unknown>[]).map(mapReport);
  const reportedIds = rows.map((row) => row.reportedId).filter((id): id is string => !!id);
  const [counts, active, statuses] = await Promise.all([
    reportCounts(reportedIds),
    activeBlockKeys(rows.map((row) => ({ blockerId: row.reporterId, reportedId: row.reportedId }))),
    accountStatusMap(reportedIds),
  ]);

  return rows.map((row) => ({
    ...row,
    reportsAgainst: row.reportedId ? counts.get(row.reportedId) ?? 0 : 0,
    blockActive:
      !!row.reporterId &&
      !!row.reportedId &&
      active.has(`${row.reporterId}:${row.reportedId}`),
    reportedAccountStatus: row.reportedId ? statuses.get(row.reportedId) ?? "active" : "active",
  }));
}

export async function countUserReports(filter: {
  status?: ReportStatus | "all";
  reason?: ReportReason | "all";
} = {}): Promise<number> {
  const sb = getSupabaseAdmin();
  let q = sb.from("user_reports").select("*", { count: "exact", head: true });
  if (filter.status && filter.status !== "all") q = q.eq("status", filter.status);
  if (filter.reason && filter.reason !== "all") q = q.eq("reason", filter.reason);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function setReportedAccountStatus(
  reportId: string,
  status: AccountStatus,
  adminEmail: string,
): Promise<void> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("user_reports")
    .select("reported_id")
    .eq("id", reportId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const reportedId = asId(data?.reported_id);
  if (!reportedId) throw new Error("Report not found");

  const { error: rpcError } = await sb.rpc("admin_set_account_status", {
    p_user_id: reportedId,
    p_status: status,
    p_admin_email: adminEmail,
  });
  if (rpcError) throw new Error(rpcError.message);
}

export async function updateUserReportStatus(id: string, status: ReportStatus): Promise<void> {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("user_reports").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function listBlockedUsers(filter: {
  q?: string;
  userId?: string;
  limit?: number;
} = {}): Promise<BlockedUserRow[]> {
  const sb = getSupabaseAdmin();
  let q = sb
    .from("blocked_users")
    .select("blocker_id, blocked_id, created_at")
    .order("created_at", { ascending: false })
    .limit(filter.limit ?? 200);
  if (filter.userId) {
    q = q.or(`blocker_id.eq.${filter.userId},blocked_id.eq.${filter.userId}`);
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const profiles = await profileMap(
    rows.flatMap((row) => [String(row.blocker_id ?? ""), String(row.blocked_id ?? "")]),
  );
  const term = cleanSearch(filter.q ?? "").toLowerCase();
  return rows
    .map((row) => {
      const blockerId = String(row.blocker_id);
      const blockedId = String(row.blocked_id);
      const blocker = profiles.get(blockerId);
      const blocked = profiles.get(blockedId);
      return {
        blockerId,
        blockedId,
        blockerName: blocker?.name ?? null,
        blockerEmail: blocker?.email ?? null,
        blockedName: blocked?.name ?? null,
        blockedEmail: blocked?.email ?? null,
        createdAt: asIso(row.created_at),
      };
    })
    .filter((row) => {
      if (!term) return true;
      return [
        row.blockerId,
        row.blockedId,
        row.blockerName,
        row.blockerEmail,
        row.blockedName,
        row.blockedEmail,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
}

export async function countBlockedUsers(): Promise<number> {
  const sb = getSupabaseAdmin();
  const { count, error } = await sb.from("blocked_users").select("*", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function listBlockEvents(filter: {
  q?: string;
  userId?: string;
  limit?: number;
} = {}): Promise<BlockEventRow[]> {
  const sb = getSupabaseAdmin();
  let q = sb
    .from("blocked_user_events")
    .select(
      "id, created_at, blocker_id, blocked_id, blocker_name, blocker_email, blocked_name, blocked_email, action, conversation_id, reason, details",
    )
    .order("created_at", { ascending: false })
    .limit(filter.limit ?? 200);
  if (filter.userId) {
    q = q.or(`blocker_id.eq.${filter.userId},blocked_id.eq.${filter.userId}`);
  }
  const term = cleanSearch(filter.q ?? "");
  if (term) {
    q = q.or(
      [
        `blocker_name.ilike.%${term}%`,
        `blocked_name.ilike.%${term}%`,
        `blocker_email.ilike.%${term}%`,
        `blocked_email.ilike.%${term}%`,
        `details.ilike.%${term}%`,
        `reason.ilike.%${term}%`,
        `action.ilike.%${term}%`,
      ].join(","),
    );
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    createdAt: asIso(row.created_at),
    blockerId: asId(row.blocker_id),
    blockedId: asId(row.blocked_id),
    blockerName: asText(row.blocker_name),
    blockerEmail: asText(row.blocker_email),
    blockedName: asText(row.blocked_name),
    blockedEmail: asText(row.blocked_email),
    action: (BLOCK_EVENT_ACTIONS as readonly string[]).includes(String(row.action))
      ? (row.action as BlockEventAction)
      : "block",
    conversationId: asId(row.conversation_id),
    reason: asText(row.reason),
    details: asText(row.details),
  }));
}

export async function listSafetyForUser(userId: string): Promise<{
  reports: UserReportRow[];
  blocks: BlockedUserRow[];
  events: BlockEventRow[];
}> {
  const [reports, blocks, events] = await Promise.all([
    listUserReports({ status: "all", userId, limit: 50 }),
    listBlockedUsers({ userId, limit: 50 }),
    listBlockEvents({ userId, limit: 50 }),
  ]);
  return { reports, blocks, events };
}
