import "server-only";

import { formatCategoryPath } from "./categoryPath";
import type { LocationFields } from "./geo";
import { haversineMiles } from "./geo";
import type { ItemListFilters } from "./itemFilters";
import { getSupabaseAdmin } from "./supabaseAdmin";
import { USERS_PAGE_SIZE } from "./userSort";

export type PageResult<T> = { rows: T[]; nextCursor: string | null };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readTrimmedString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function iso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function firstImageUrl(urls: unknown): string | null {
  if (!Array.isArray(urls)) return null;
  for (const entry of urls) {
    if (typeof entry === "string" && /^https?:\/\//i.test(entry)) return entry;
  }
  return null;
}

type GeoPlace = {
  city: string | null;
  zipCode: string | null;
  latitude: number | null;
  longitude: number | null;
};

const EMPTY_PLACE: GeoPlace = {
  city: null,
  zipCode: null,
  latitude: null,
  longitude: null,
};

function readLoc(loc: unknown): GeoPlace {
  const o = asRecord(loc);
  return {
    city: readTrimmedString(o.city),
    zipCode: readTrimmedString(o.zipCode) ?? readTrimmedString(o.zip),
    latitude: typeof o.latitude === "number" ? o.latitude : null,
    longitude: typeof o.longitude === "number" ? o.longitude : null,
  };
}

function milesBetween(a: GeoPlace, b: GeoPlace): number | null {
  if (
    a.latitude == null ||
    a.longitude == null ||
    b.latitude == null ||
    b.longitude == null
  ) {
    return null;
  }
  return haversineMiles(
    { latitude: a.latitude, longitude: a.longitude },
    { latitude: b.latitude, longitude: b.longitude },
  );
}

async function countExact(
  table: string,
  apply?: (q: ReturnType<ReturnType<typeof getSupabaseAdmin>["from"]>) => unknown,
): Promise<number> {
  const sb = getSupabaseAdmin();
  let q = sb.from(table).select("*", { count: "exact", head: true });
  if (apply) q = apply(q as never) as typeof q;
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Registered accounts only — anonymous guests live under Users → Guests. */
function onlyRegisteredProfiles<T extends { not: Function; neq: Function }>(q: T): T {
  return (q as any).not("email", "is", null).neq("email", "") as T;
}

async function createdAtBeforeCursor(
  table: string,
  idField: string,
  cursorId: string | undefined,
  orderCol: string,
): Promise<string | null> {
  if (!cursorId) return null;
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from(table)
    .select(orderCol)
    .eq(idField, cursorId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object") return null;
  const value = (data as unknown as Record<string, unknown>)[orderCol];
  return typeof value === "string" ? value : null;
}

// ─── KPIs ────────────────────────────────────────────────────────────────────

export type Kpis = {
  totalUsers: number;
  newUsers7d: number;
  newUsers30d: number;
  totalItems: number;
  newItems7d: number;
  newItems30d: number;
  totalTransactions: number;
  openClaims: number;
  frozenAccounts: number;
  overdueRentals: number;
  itemsGiven: number;
  itemsBorrowed: number;
};

export async function getKpis(): Promise<Kpis> {
  const sb = getSupabaseAdmin();
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  const [
    totalUsers,
    newUsers7d,
    newUsers30d,
    totalItems,
    newItems7d,
    newItems30d,
    totalTransactions,
    frozenAccounts,
    itemsGiven,
    itemsBorrowed,
    disputedRequests,
    disputedTx,
    overdueRentals,
  ] = await Promise.all([
    countExact("profiles", (q) => onlyRegisteredProfiles(q as any)),
    countExact("profiles", (q) =>
      onlyRegisteredProfiles(q as any).gte("created_at", sevenDaysAgo),
    ),
    countExact("profiles", (q) =>
      onlyRegisteredProfiles(q as any).gte("created_at", thirtyDaysAgo),
    ),
    countExact("items"),
    countExact("items", (q) => (q as any).gte("created_at", sevenDaysAgo)),
    countExact("items", (q) => (q as any).gte("created_at", thirtyDaysAgo)),
    countExact("transactions"),
    countExact("profiles", (q) =>
      onlyRegisteredProfiles(q as any).in("account_status", [
        "suspended",
        "banned",
      ]),
    ),
    countExact("items", (q) => (q as any).eq("status", "given")),
    countExact("items", (q) => (q as any).eq("status", "rented")),
    countExact("requests", (q) =>
      (q as any).in("status", ["disputed", "escalated"]),
    ),
    countExact("transactions", (q) =>
      (q as any).in("status", ["disputed", "escalated"]),
    ),
    (async () => {
      // Overdue = active_rental with source.currentDueDate in the past
      const { data, error } = await sb
        .from("transactions")
        .select("id, source")
        .eq("status", "active_rental")
        .limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []).filter((row) => {
        const due = asRecord(row.source).currentDueDate;
        if (typeof due !== "string") return false;
        return due < nowIso;
      }).length;
    })(),
  ]);

  // Open penalties: escalated or disputedAt set
  const { data: penaltyRows, error: penErr } = await sb
    .from("penalties")
    .select("id, status, source")
    .limit(200);
  if (penErr) throw new Error(penErr.message);
  const openPenalties = (penaltyRows ?? []).filter((p) => {
    if (p.status === "escalated") return true;
    return asRecord(p.source).disputedAt != null;
  }).length;

  return {
    totalUsers,
    newUsers7d,
    newUsers30d,
    totalItems,
    newItems7d,
    newItems30d,
    totalTransactions,
    openClaims: openPenalties + disputedRequests + disputedTx,
    frozenAccounts,
    overdueRentals,
    itemsGiven,
    itemsBorrowed,
  };
}

// ─── Users ───────────────────────────────────────────────────────────────────

export type UserRow = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  accountStatus: string;
  isAccountFrozen: boolean;
  unresolvedPenaltyAmount: number;
  listedItemCount: number;
  borrowedItemCount: number;
  points: number;
  rating: number;
  createdAt: string | null;
  lastSignInAt: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
};

function mapProfile(row: Record<string, unknown>): UserRow {
  const source = asRecord(row.source);
  const address = asRecord(source.address);
  const location = asRecord(source.location);
  const status = String(row.account_status ?? "active");
  return {
    userId: String(row.id),
    firstName: String(row.first_name ?? ""),
    lastName: String(row.last_name ?? ""),
    email: String(row.email ?? ""),
    accountStatus: status,
    isAccountFrozen: status === "suspended" || status === "banned",
    unresolvedPenaltyAmount:
      typeof source.unresolvedPenaltyAmount === "number"
        ? source.unresolvedPenaltyAmount
        : 0,
    listedItemCount:
      typeof source.listedItemCount === "number" ? source.listedItemCount : 0,
    borrowedItemCount:
      typeof source.borrowedItemCount === "number"
        ? source.borrowedItemCount
        : 0,
    points: typeof row.points === "number" ? row.points : 0,
    rating:
      typeof row.rating_avg === "number"
        ? row.rating_avg
        : Number(row.rating_avg) || 0,
    createdAt: iso(row.created_at),
    lastSignInAt: null,
    city:
      readTrimmedString(location.city) ?? readTrimmedString(address.city),
    state:
      readTrimmedString(location.state) ?? readTrimmedString(address.state),
    zipCode:
      readTrimmedString(location.zipCode) ??
      readTrimmedString(address.zip) ??
      readTrimmedString(address.zipCode),
  };
}

async function attachLastSignIn(rows: UserRow[]): Promise<UserRow[]> {
  if (rows.length === 0) return rows;
  const sb = getSupabaseAdmin();
  const lastById = new Map<string, string | null>();
  await Promise.all(
    rows.map(async (row) => {
      const { data, error } = await sb.auth.admin.getUserById(row.userId);
      if (error || !data.user) {
        lastById.set(row.userId, null);
        return;
      }
      lastById.set(row.userId, iso(data.user.last_sign_in_at));
    }),
  );
  return rows.map((row) => ({
    ...row,
    lastSignInAt: lastById.get(row.userId) ?? null,
  }));
}

export async function getUsersCount(): Promise<number> {
  return countExact("profiles", (q) => onlyRegisteredProfiles(q as any));
}

export async function searchUsers(term: string): Promise<UserRow[]> {
  const sb = getSupabaseAdmin();
  const trimmed = term.trim();
  if (!trimmed) {
    const { data, error } = await onlyRegisteredProfiles(
      sb.from("profiles").select("*"),
    )
      .order("created_at", { ascending: false })
      .limit(USERS_PAGE_SIZE);
    if (error) throw new Error(error.message);
    return attachLastSignIn(
      (data ?? []).map((r) => mapProfile(r as Record<string, unknown>)),
    );
  }

  const pattern = `%${trimmed}%`;
  const [byEmail, byFirst, byLast, byId] = await Promise.all([
    onlyRegisteredProfiles(sb.from("profiles").select("*"))
      .ilike("email", pattern)
      .limit(USERS_PAGE_SIZE),
    onlyRegisteredProfiles(sb.from("profiles").select("*"))
      .ilike("first_name", pattern)
      .limit(USERS_PAGE_SIZE),
    onlyRegisteredProfiles(sb.from("profiles").select("*"))
      .ilike("last_name", pattern)
      .limit(USERS_PAGE_SIZE),
    getUserById(trimmed),
  ]);
  for (const res of [byEmail, byFirst, byLast]) {
    if (res.error) throw new Error(res.error.message);
  }
  const byIdMap = new Map<string, UserRow>();
  for (const res of [byEmail, byFirst, byLast]) {
    for (const row of res.data ?? []) {
      const mapped = mapProfile(row as Record<string, unknown>);
      byIdMap.set(mapped.userId, mapped);
    }
  }
  // Direct ID lookup may hit a guest profile; omit empty accounts from Users.
  if (byId && byId.email.trim()) byIdMap.set(byId.userId, byId);
  return attachLastSignIn(Array.from(byIdMap.values()).slice(0, USERS_PAGE_SIZE));
}

export async function getUserById(userId: string): Promise<UserRow | null> {
  const sb = getSupabaseAdmin();
  const { data: byPk, error: e1 } = await sb
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  if (!e1 && byPk) {
    const [row] = await attachLastSignIn([
      mapProfile(byPk as Record<string, unknown>),
    ]);
    return row ?? null;
  }

  const { data: byLegacy, error: e2 } = await sb
    .from("profiles")
    .select("*")
    .eq("legacy_firebase_id", userId)
    .maybeSingle();
  if (e2) throw new Error(e2.message);
  if (!byLegacy) return null;
  const [row] = await attachLastSignIn([
    mapProfile(byLegacy as Record<string, unknown>),
  ]);
  return row ?? null;
}

export type UserListQuery = {
  cursorId?: string;
  page?: number;
  limit?: number;
};

export async function getUsersPage(
  query: UserListQuery | string = {},
): Promise<PageResult<UserRow>> {
  const opts: UserListQuery =
    typeof query === "string" ? { cursorId: query } : query;
  const limitN = opts.limit ?? USERS_PAGE_SIZE;
  const page = Math.max(1, opts.page ?? 1);
  const from = (page - 1) * limitN;
  const to = from + limitN - 1;

  const sb = getSupabaseAdmin();
  const { data, error } = await onlyRegisteredProfiles(
    sb.from("profiles").select("*"),
  )
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(from, to);
  if (error) throw new Error(error.message);

  const rows = await attachLastSignIn(
    (data ?? []).map((r) => mapProfile(r as Record<string, unknown>)),
  );
  const nextCursor = rows.length === limitN ? "1" : null;
  return { rows, nextCursor };
}

// ─── Items ───────────────────────────────────────────────────────────────────

export type ItemRow = {
  itemId: string;
  title: string;
  description: string;
  condition: string;
  estimatedValue: number;
  ownerId: string;
  status: string;
  pointsToAcquire: number;
  pointsToRent: number;
  currentBorrowerId: string | null;
  listedAt: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  subcategoryId: string | null;
  subsubcategoryId: string | null;
  categoryPath: string | null;
  ownerWillingToDropoff: boolean;
  zipCode: string | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  locationGeohash: string | null;
};

function mapItem(row: Record<string, unknown>): ItemRow {
  const loc = asRecord(row.location);
  const categoryIds = {
    categoryId: readTrimmedString(row.category_id),
    subcategoryId: readTrimmedString(row.subcategory_id),
    subsubcategoryId: readTrimmedString(row.subsubcategory_id),
  };
  return {
    itemId: String(row.id),
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    condition: String(row.condition ?? "unknown"),
    estimatedValue:
      typeof row.estimated_value === "number" ? row.estimated_value : 0,
    ownerId: String(row.owner_id ?? ""),
    status: String(row.status ?? "unknown"),
    pointsToAcquire:
      typeof row.points_to_acquire === "number" ? row.points_to_acquire : 0,
    pointsToRent:
      typeof row.points_to_rent === "number" ? row.points_to_rent : 0,
    currentBorrowerId: row.current_borrower_id
      ? String(row.current_borrower_id)
      : null,
    listedAt: iso(row.created_at),
    imageUrl:
      firstImageUrl(row.thumbnail_urls) ?? firstImageUrl(row.image_urls),
    categoryId: categoryIds.categoryId,
    subcategoryId: categoryIds.subcategoryId,
    subsubcategoryId: categoryIds.subsubcategoryId,
    categoryPath: formatCategoryPath(categoryIds),
    ownerWillingToDropoff: row.owner_willing_to_dropoff === true,
    zipCode: readTrimmedString(loc.zipCode),
    locationLatitude:
      typeof loc.latitude === "number" ? loc.latitude : null,
    locationLongitude:
      typeof loc.longitude === "number" ? loc.longitude : null,
    locationGeohash: readTrimmedString(loc.geohash),
  };
}

function matchesItemFilters(
  item: ItemRow,
  filters: ItemListFilters = {},
): boolean {
  if (filters.status && filters.status !== "all" && item.status !== filters.status) {
    return false;
  }
  if (filters.dropoff === "yes" && !item.ownerWillingToDropoff) return false;
  if (filters.dropoff === "no" && item.ownerWillingToDropoff) return false;
  return true;
}

function itemListFiltersActive(filters: ItemListFilters = {}): boolean {
  return (
    (!!filters.status && filters.status !== "all") ||
    filters.dropoff === "yes" ||
    filters.dropoff === "no"
  );
}

export async function getItemsCount(
  filters: ItemListFilters = {},
): Promise<number> {
  if (!itemListFiltersActive(filters)) return countExact("items");
  if (filters.status && filters.status !== "all" && (!filters.dropoff || filters.dropoff === "all")) {
    return countExact("items", (q) => (q as any).eq("status", filters.status));
  }
  if (filters.dropoff === "yes" && (!filters.status || filters.status === "all")) {
    return countExact("items", (q) =>
      (q as any).eq("owner_willing_to_dropoff", true),
    );
  }
  const sb = getSupabaseAdmin();
  let q = sb.from("items").select("id, status, owner_willing_to_dropoff");
  if (filters.status && filters.status !== "all") {
    q = q.eq("status", filters.status);
  }
  const { data, error } = await q.limit(5000);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((r) => mapItem(r as Record<string, unknown>))
    .filter((item) => matchesItemFilters(item, filters)).length;
}

export async function searchItems(
  term: string,
  filters: ItemListFilters = {},
): Promise<ItemRow[]> {
  const sb = getSupabaseAdmin();
  const trimmed = term.trim();
  const apply = (rows: ItemRow[]) =>
    rows.filter((item) => matchesItemFilters(item, filters)).slice(0, 25);

  if (!trimmed) {
    const { data, error } = await sb
      .from("items")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(25);
    if (error) throw new Error(error.message);
    return apply((data ?? []).map((r) => mapItem(r as Record<string, unknown>)));
  }

  // Prefer RPC search when available; fall back to ilike.
  const { data: rpcData, error: rpcError } = await sb.rpc("search_items", {
    p_query: trimmed,
    p_limit: 25,
    p_offset: 0,
  });
  if (!rpcError && Array.isArray(rpcData)) {
    return apply(
      rpcData.map((r) => mapItem(r as Record<string, unknown>)),
    );
  }

  const pattern = `%${trimmed}%`;
  const [byTitle, byDesc, byId] = await Promise.all([
    sb
      .from("items")
      .select("*")
      .ilike("title", pattern)
      .order("created_at", { ascending: false })
      .limit(25),
    sb
      .from("items")
      .select("*")
      .ilike("description", pattern)
      .order("created_at", { ascending: false })
      .limit(25),
    getItemById(trimmed),
  ]);
  if (byTitle.error) throw new Error(byTitle.error.message);
  if (byDesc.error) throw new Error(byDesc.error.message);
  const map = new Map<string, ItemRow>();
  for (const row of [...(byTitle.data ?? []), ...(byDesc.data ?? [])]) {
    const mapped = mapItem(row as Record<string, unknown>);
    map.set(mapped.itemId, mapped);
  }
  if (byId) map.set(byId.itemId, byId);
  return apply(Array.from(map.values()));
}

const ITEM_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function getItemById(itemId: string): Promise<ItemRow | null> {
  const sb = getSupabaseAdmin();
  if (ITEM_UUID_RE.test(itemId)) {
    const { data: byPk, error: e1 } = await sb
      .from("items")
      .select("*")
      .eq("id", itemId)
      .maybeSingle();
    if (e1) throw new Error(e1.message);
    if (byPk) return mapItem(byPk as Record<string, unknown>);
  }

  const { data: byLegacy, error: e2 } = await sb
    .from("items")
    .select("*")
    .eq("legacy_firebase_id", itemId)
    .maybeSingle();
  if (e2) throw new Error(e2.message);
  return byLegacy ? mapItem(byLegacy as Record<string, unknown>) : null;
}

export async function getItemsBrowse(
  cursorId: string | undefined,
  filters: ItemListFilters = {},
  limitN = 25,
): Promise<PageResult<ItemRow> & { total: number }> {
  const sb = getSupabaseAdmin();
  const total = await getItemsCount(filters);
  const before = await createdAtBeforeCursor(
    "items",
    "id",
    cursorId,
    "created_at",
  );

  let q = sb
    .from("items")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limitN * (itemListFiltersActive(filters) ? 4 : 1));
  if (before) q = q.lt("created_at", before);
  if (filters.status && filters.status !== "all") {
    q = q.eq("status", filters.status);
  }
  if (filters.dropoff === "yes") {
    q = q.eq("owner_willing_to_dropoff", true);
  }

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const matched = (data ?? [])
    .map((r) => mapItem(r as Record<string, unknown>))
    .filter((item) => matchesItemFilters(item, filters))
    .slice(0, limitN);
  const nextCursor =
    matched.length === limitN
      ? matched[matched.length - 1]?.itemId ?? null
      : null;
  return { rows: matched, nextCursor, total };
}

export async function getItemsPage(
  cursorId?: string,
  limitN = 25,
  filters: ItemListFilters = {},
): Promise<PageResult<ItemRow>> {
  const browse = await getItemsBrowse(cursorId, filters, limitN);
  return { rows: browse.rows, nextCursor: browse.nextCursor };
}

export async function getItemsForOwner(
  userId: string,
  limitN = 50,
): Promise<ItemRow[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("items")
    .select("*")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(limitN);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => mapItem(r as Record<string, unknown>));
}

// ─── Transactions ────────────────────────────────────────────────────────────

export type TransactionStatus =
  | "pending_approval"
  | "pending_pickup"
  | "active_pickup"
  | "active_rental"
  | "completed_get"
  | "completed_return_on_time"
  | "completed_return_late"
  | "voided"
  | "defaulted_lost"
  | "defaulted_lost_by_borrower"
  | "defaulted_damaged_by_borrower"
  | "defaulted_not_returned"
  | "disputed"
  | "escalated"
  | "pending_return";

export type TransactionRow = {
  transactionId: string;
  itemId: string;
  ownerId: string;
  borrowerId: string;
  transactionType: "get" | "borrow";
  status: TransactionStatus;
  pointsExchanged: number;
  pickupDate: string | null;
  currentDueDate: string | null;
  returnedDate: string | null;
  completionDate: string | null;
  createdAt: string | null;
  collateralHeld: number;
  collateralRefunded: boolean;
  lateFeePoints: number;
  extensionCount: number;
  penaltyReason: string | null;
  disputeReason: string | null;
  borrowerRating: number | null;
  ownerRating: number | null;
};

const TRANSACTION_STATUS_GROUPS = {
  active: [
    "pending_approval",
    "pending_pickup",
    "active_pickup",
    "active_rental",
    "pending_return",
  ],
  completed: [
    "completed_get",
    "completed_return_on_time",
    "completed_return_late",
  ],
  disputed: ["disputed", "escalated"],
} as const;

export type TransactionFilter =
  | "all"
  | "active"
  | "overdue"
  | "completed"
  | "disputed";

function mapTransaction(row: Record<string, unknown>): TransactionRow {
  const source = asRecord(row.source);
  return {
    transactionId: String(row.id),
    itemId: String(row.item_id ?? ""),
    ownerId: String(row.owner_id ?? ""),
    borrowerId: String(row.borrower_id ?? ""),
    transactionType: row.transaction_type === "get" ? "get" : "borrow",
    status: (row.status as TransactionStatus) ?? "pending_pickup",
    pointsExchanged:
      typeof row.points_exchanged === "number" ? row.points_exchanged : 0,
    pickupDate: iso(source.pickupDate) ?? iso(source.pickup_date),
    currentDueDate:
      iso(source.currentDueDate) ?? iso(source.current_due_date),
    returnedDate: iso(source.returnedDate) ?? iso(source.returned_date),
    completionDate:
      iso(source.completionDate) ?? iso(source.completion_date),
    createdAt: iso(row.created_at),
    collateralHeld:
      typeof row.collateral_held === "number" ? row.collateral_held : 0,
    collateralRefunded:
      typeof row.collateral_refunded === "number"
        ? row.collateral_refunded > 0
        : !!row.collateral_refunded,
    lateFeePoints:
      typeof row.late_fee_points === "number" ? row.late_fee_points : 0,
    extensionCount:
      typeof source.extensionCount === "number" ? source.extensionCount : 0,
    penaltyReason: readTrimmedString(source.penaltyReason),
    disputeReason: readTrimmedString(
      asRecord(source.disputeDetails).disputeReason,
    ),
    borrowerRating:
      typeof source.borrowerRating === "number" ? source.borrowerRating : null,
    ownerRating:
      typeof source.ownerRating === "number" ? source.ownerRating : null,
  };
}

export async function getTransactions(
  filter: TransactionFilter,
  cursorId?: string,
  limitN = 25,
): Promise<PageResult<TransactionRow>> {
  const sb = getSupabaseAdmin();
  const before = await createdAtBeforeCursor(
    "transactions",
    "id",
    cursorId,
    "created_at",
  );

  let q = sb
    .from("transactions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limitN);

  if (filter === "active") {
    q = q.in("status", [...TRANSACTION_STATUS_GROUPS.active]);
  } else if (filter === "completed") {
    q = q.in("status", [...TRANSACTION_STATUS_GROUPS.completed]);
  } else if (filter === "disputed") {
    q = q.in("status", [...TRANSACTION_STATUS_GROUPS.disputed]);
  } else if (filter === "overdue") {
    // Fetch active rentals then filter by due date in memory (due lives in source jsonb)
    q = q.eq("status", "active_rental").limit(Math.max(limitN * 5, 100));
  }

  if (before && filter !== "overdue") q = q.lt("created_at", before);

  const { data, error } = await q;
  if (error) throw new Error(error.message);

  let rows = (data ?? []).map((r) =>
    mapTransaction(r as Record<string, unknown>),
  );

  if (filter === "overdue") {
    const now = new Date().toISOString();
    rows = rows
      .filter((r) => r.currentDueDate && r.currentDueDate < now)
      .sort((a, b) =>
        (a.currentDueDate ?? "").localeCompare(b.currentDueDate ?? ""),
      );
    if (cursorId) {
      const idx = rows.findIndex((r) => r.transactionId === cursorId);
      rows = idx >= 0 ? rows.slice(idx + 1) : rows;
    }
    rows = rows.slice(0, limitN);
  }

  const nextCursor =
    rows.length === limitN
      ? rows[rows.length - 1]?.transactionId ?? null
      : null;
  return { rows, nextCursor };
}

export type TransactionRowWithLocation = TransactionRow & LocationFields;

export async function enrichTransactionsWithLocations(
  rows: TransactionRow[],
): Promise<TransactionRowWithLocation[]> {
  const sb = getSupabaseAdmin();
  const itemIds = [...new Set(rows.map((r) => r.itemId).filter(Boolean))];
  const requesterIds = [
    ...new Set(rows.map((r) => r.borrowerId).filter(Boolean)),
  ];

  const itemById = new Map<string, GeoPlace>();
  const requesterById = new Map<string, GeoPlace>();

  if (itemIds.length > 0) {
    const { data, error } = await sb
      .from("items")
      .select("id, location")
      .in("id", itemIds);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      itemById.set(String(row.id), readLoc(row.location));
    }
  }

  if (requesterIds.length > 0) {
    const { data, error } = await sb
      .from("profiles")
      .select("id, source")
      .in("id", requesterIds);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const source = asRecord(row.source);
      const place = {
        ...readLoc(source.location),
        city:
          readTrimmedString(asRecord(source.location).city) ??
          readTrimmedString(asRecord(source.address).city),
        zipCode:
          readTrimmedString(asRecord(source.location).zipCode) ??
          readTrimmedString(asRecord(source.address).zip),
      };
      requesterById.set(String(row.id), place);
    }
  }

  return rows.map((row) => {
    const item = itemById.get(row.itemId) ?? EMPTY_PLACE;
    const requester = requesterById.get(row.borrowerId) ?? EMPTY_PLACE;
    return {
      ...row,
      itemCity: item.city,
      itemZipCode: item.zipCode,
      requesterCity: requester.city,
      requesterZipCode: requester.zipCode,
      distanceMiles: milesBetween(item, requester),
    };
  });
}

export async function getTransactionsAsBorrower(
  userId: string,
  limitN = 50,
): Promise<TransactionRow[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("transactions")
    .select("*")
    .eq("borrower_id", userId)
    .order("created_at", { ascending: false })
    .limit(limitN);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => mapTransaction(r as Record<string, unknown>));
}

export async function getTransactionsAsOwner(
  userId: string,
  limitN = 50,
): Promise<TransactionRow[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("transactions")
    .select("*")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(limitN);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => mapTransaction(r as Record<string, unknown>));
}

export async function getTransactionsForItem(
  itemId: string,
  limitN = 50,
): Promise<TransactionRow[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("transactions")
    .select("*")
    .eq("item_id", itemId)
    .order("created_at", { ascending: false })
    .limit(limitN);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => mapTransaction(r as Record<string, unknown>));
}

// ─── Claims (penalties / requests / disputed tx) ─────────────────────────────

export type ClaimRow = {
  id: string;
  kind: "penalty" | "request" | "transaction";
  status: string;
  userId: string | null;
  relatedUserIds: string[];
  itemId: string | null;
  transactionId: string | null;
  reason: string | null;
  amount: number | null;
  createdAt: string | null;
};

export async function getClaims(): Promise<ClaimRow[]> {
  const sb = getSupabaseAdmin();
  const [{ data: penalties, error: pErr }, { data: requests, error: rErr }, { data: txs, error: tErr }] =
    await Promise.all([
      sb.from("penalties").select("*").limit(100),
      sb
        .from("requests")
        .select("*")
        .in("status", ["disputed", "escalated"])
        .limit(50),
      sb
        .from("transactions")
        .select("*")
        .in("status", [...TRANSACTION_STATUS_GROUPS.disputed])
        .limit(50),
    ]);
  if (pErr) throw new Error(pErr.message);
  if (rErr) throw new Error(rErr.message);
  if (tErr) throw new Error(tErr.message);

  const penaltyRows: ClaimRow[] = (penalties ?? [])
    .filter((p) => {
      if (p.status === "escalated") return true;
      return asRecord(p.source).disputedAt != null;
    })
    .map((p) => {
      const source = asRecord(p.source);
      return {
        id: String(p.id),
        kind: "penalty" as const,
        status: String(p.status),
        userId: p.user_id ? String(p.user_id) : null,
        relatedUserIds: p.user_id ? [String(p.user_id)] : [],
        itemId: p.item_id ? String(p.item_id) : null,
        transactionId: p.transaction_id ? String(p.transaction_id) : null,
        reason:
          readTrimmedString(source.disputeReason) ??
          readTrimmedString(source.penaltyReason),
        amount:
          typeof p.penalty_amount === "number"
            ? p.penalty_amount
            : typeof source.penaltyAmount === "number"
              ? source.penaltyAmount
              : null,
        createdAt: iso(p.created_at),
      };
    });

  const requestRows: ClaimRow[] = (requests ?? []).map((r) => {
    const source = asRecord(r.source);
    return {
      id: String(r.id),
      kind: "request" as const,
      status: String(r.status),
      userId: r.from_user_id ? String(r.from_user_id) : null,
      relatedUserIds: [r.from_user_id, r.owner_id].filter(Boolean).map(String),
      itemId: r.item_id ? String(r.item_id) : null,
      transactionId: null,
      reason: readTrimmedString(
        asRecord(source.disputeDetails).disputeReason,
      ),
      amount: null,
      createdAt: iso(r.created_at),
    };
  });

  const txRows: ClaimRow[] = (txs ?? []).map((t) => {
    const source = asRecord(t.source);
    return {
      id: String(t.id),
      kind: "transaction" as const,
      status: String(t.status),
      userId: t.borrower_id ? String(t.borrower_id) : null,
      relatedUserIds: [t.owner_id, t.borrower_id].filter(Boolean).map(String),
      itemId: t.item_id ? String(t.item_id) : null,
      transactionId: String(t.id),
      reason: readTrimmedString(
        asRecord(source.disputeDetails).disputeReason,
      ),
      amount: null,
      createdAt: iso(t.created_at),
    };
  });

  return [...penaltyRows, ...requestRows, ...txRows].sort((a, b) =>
    (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
  );
}

export async function getClaimsForUser(userId: string): Promise<ClaimRow[]> {
  const claims = await getClaims();
  return claims.filter((c) => c.relatedUserIds.includes(userId));
}

export async function getClaimsForItem(itemId: string): Promise<ClaimRow[]> {
  const claims = await getClaims();
  return claims.filter((c) => c.itemId === itemId);
}

// ─── Points ledger ───────────────────────────────────────────────────────────

export type PointsTransactionType =
  | "earned"
  | "spent"
  | "bonus"
  | "penalty"
  | "refund"
  | "purchase";

export type PointsTransactionRow = {
  id: string;
  type: PointsTransactionType;
  category: string;
  amount: number;
  balance: number;
  description: string;
  relatedItemId: string | null;
  relatedItemTitle: string | null;
  otherPartyUserId: string | null;
  otherPartyName: string | null;
  createdAt: string | null;
};

export async function getPointsTransactionsForUser(
  userId: string,
  limitN = 100,
): Promise<PointsTransactionRow[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("points_ledger")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limitN);
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const amount = typeof row.amount === "number" ? row.amount : 0;
    const category = String(row.category ?? "other");
    let type: PointsTransactionType = amount > 0 ? "earned" : "spent";
    if (/penalty/i.test(category)) type = "penalty";
    else if (/bonus|signup|reward/i.test(category)) type = "bonus";
    else if (/refund/i.test(category)) type = "refund";
    else if (/purchase|stripe|buy/i.test(category)) type = "purchase";

    return {
      id: String(row.id),
      type,
      category,
      amount,
      balance:
        typeof row.balance_after === "number" ? row.balance_after : 0,
      description: String(row.description ?? ""),
      relatedItemId: null,
      relatedItemTitle: null,
      otherPartyUserId: null,
      otherPartyName: null,
      createdAt: iso(row.created_at),
    };
  });
}

// ─── Wishlist ────────────────────────────────────────────────────────────────

export type WishlistRow = {
  wishlistId: string;
  userId: string;
  itemTitle: string;
  description: string | null;
  priority: string;
  status: string;
  createdAt: string | null;
  matchedItemId: string | null;
  matchedItemTitle: string | null;
  matchedAt: string | null;
  notifiedItemIds: string[];
  notifiedAt: string | null;
  notificationSent: boolean;
  notificationRead: boolean | null;
};

export type WishlistRowWithUser = WishlistRow & {
  userFirstName: string;
  userLastName: string;
  userEmail: string;
};

export async function getWishlistCount(): Promise<number> {
  return countExact("wishlist");
}

export async function getWishlistPage(
  cursorId?: string,
  limitN = 25,
): Promise<PageResult<WishlistRow>> {
  const sb = getSupabaseAdmin();
  const before = await createdAtBeforeCursor(
    "wishlist",
    "id",
    cursorId,
    "created_at",
  );
  let q = sb
    .from("wishlist")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limitN);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q;
  if (error) throw new Error(error.message);

  const rows: WishlistRow[] = (data ?? []).map((row) => {
    const source = asRecord(row.source);
    const notifiedItemIds = Array.isArray(row.notified_item_ids)
      ? row.notified_item_ids.filter(
          (id: unknown): id is string =>
            typeof id === "string" && id.trim().length > 0,
        )
      : [];
    const matchedItemId = readTrimmedString(row.matched_item_id);
    return {
      wishlistId: String(row.id),
      userId: String(row.user_id ?? ""),
      itemTitle: String(row.item_title ?? ""),
      description: readTrimmedString(source.description),
      priority: readTrimmedString(source.priority) ?? "medium",
      status: String(row.status ?? "active"),
      createdAt: iso(row.created_at),
      matchedItemId,
      matchedItemTitle: readTrimmedString(row.matched_item_title),
      matchedAt: iso(row.matched_at),
      notifiedItemIds,
      notifiedAt: null,
      notificationSent:
        !!matchedItemId && notifiedItemIds.includes(matchedItemId),
      notificationRead: null,
    };
  });
  const nextCursor =
    rows.length === limitN ? rows[rows.length - 1]?.wishlistId ?? null : null;
  return { rows, nextCursor };
}

export async function enrichWishlistWithUsers(
  rows: WishlistRow[],
): Promise<WishlistRowWithUser[]> {
  const sb = getSupabaseAdmin();
  const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean))];
  const userById = new Map<
    string,
    { firstName: string; lastName: string; email: string }
  >();

  if (userIds.length > 0) {
    const { data, error } = await sb
      .from("profiles")
      .select("id, first_name, last_name, email")
      .in("id", userIds);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      userById.set(String(row.id), {
        firstName: String(row.first_name ?? ""),
        lastName: String(row.last_name ?? ""),
        email: String(row.email ?? ""),
      });
    }
  }

  const withUsers = rows.map((row) => {
    const user = userById.get(row.userId);
    return {
      ...row,
      userFirstName: user?.firstName ?? "",
      userLastName: user?.lastName ?? "",
      userEmail: user?.email ?? "",
    };
  });

  return attachWishlistNotifications(withUsers);
}

function notificationWishlistId(source: unknown): string | null {
  const root = asRecord(source);
  const data = asRecord(root.data);
  const nav = asRecord(root.navigationData);
  return (
    readTrimmedString(data.wishlistId) ??
    readTrimmedString(nav.wishlistId) ??
    null
  );
}

async function attachWishlistNotifications(
  rows: WishlistRowWithUser[],
): Promise<WishlistRowWithUser[]> {
  if (rows.length === 0) return rows;
  const sb = getSupabaseAdmin();
  const wishIds = rows.map((r) => r.wishlistId);
  const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean))];

  const [claimsRes, notesRes] = await Promise.all([
    sb
      .from("wishlist_match_claims")
      .select("wishlist_id, item_id, notified_at")
      .in("wishlist_id", wishIds),
    userIds.length > 0
      ? sb
          .from("notifications")
          .select("user_id, is_read, created_at, source")
          .eq("type", "wishlist_match")
          .in("user_id", userIds)
          .order("created_at", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
  ]);
  if (claimsRes.error) throw new Error(claimsRes.error.message);
  if (notesRes.error) throw new Error(notesRes.error.message);

  const claimAt = new Map<string, string>();
  for (const claim of claimsRes.data ?? []) {
    const rec = asRecord(claim);
    const wishId = String(rec.wishlist_id ?? "");
    const at = iso(rec.notified_at);
    if (!wishId || !at) continue;
    const prev = claimAt.get(wishId);
    if (!prev || at > prev) claimAt.set(wishId, at);
  }

  const noteByWish = new Map<
    string,
    { at: string | null; read: boolean }
  >();
  for (const note of notesRes.data ?? []) {
    const rec = asRecord(note);
    const wishId = notificationWishlistId(rec.source);
    if (!wishId || noteByWish.has(wishId)) continue;
    noteByWish.set(wishId, {
      at: iso(rec.created_at),
      read: rec.is_read === true,
    });
  }

  return rows.map((row) => {
    const note = noteByWish.get(row.wishlistId);
    const claimedAt = claimAt.get(row.wishlistId) ?? null;
    const sent =
      !!note ||
      (row.matchedItemId
        ? row.notifiedItemIds.includes(row.matchedItemId)
        : row.notifiedItemIds.length > 0);
    return {
      ...row,
      notifiedAt: note?.at ?? claimedAt ?? row.matchedAt,
      notificationSent: sent,
      notificationRead: note ? note.read : null,
    };
  });
}

// ─── Guests ──────────────────────────────────────────────────────────────────

export type GuestUserRow = {
  uid: string;
  createdAt: string | null;
  lastSignInAt: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  locationUpdatedAt: string | null;
  recentSearches: string[];
  recentCategories: string[];
};

function isAnonymousAuthUser(user: {
  is_anonymous?: boolean;
  email?: string;
  phone?: string;
  identities?: { provider?: string }[] | null;
}): boolean {
  if (user.is_anonymous === true) return true;
  const identities = user.identities ?? [];
  const onlyAnon =
    identities.length === 0 ||
    identities.every((i) => !i.provider || i.provider === "anonymous");
  return onlyAnon && !user.email?.trim() && !user.phone?.trim();
}

/**
 * Anonymous browse accounts from Supabase Auth, with city/searches from
 * guest_sessions when the app has written a row.
 */
export async function getGuestUsers(): Promise<GuestUserRow[]> {
  const sb = getSupabaseAdmin();
  const guests: GuestUserRow[] = [];
  const perPage = 1000;

  for (let page = 1; page <= 100; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const batch = data?.users ?? [];
    for (const user of batch) {
      if (!isAnonymousAuthUser(user)) continue;
      guests.push({
        uid: user.id,
        createdAt: iso(user.created_at),
        lastSignInAt: iso(user.last_sign_in_at),
        city: null,
        state: null,
        country: null,
        locationUpdatedAt: null,
        recentSearches: [],
        recentCategories: [],
      });
    }
    if (batch.length < perPage) break;
  }

  const byId = new Map(guests.map((guest) => [guest.uid, guest]));
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await sb
      .from("guest_sessions")
      .select(
        "user_id, city, state, country, recent_searches, recent_categories, last_seen_at",
      )
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    for (const row of batch) {
      const rec = asRecord(row);
      const guest = byId.get(String(rec.user_id ?? ""));
      if (!guest) continue;
      guest.city = readTrimmedString(rec.city);
      guest.state = readTrimmedString(rec.state);
      guest.country = readTrimmedString(rec.country);
      guest.locationUpdatedAt = iso(rec.last_seen_at);
      guest.recentSearches = Array.isArray(rec.recent_searches)
        ? rec.recent_searches.filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0,
          )
        : [];
      guest.recentCategories = Array.isArray(rec.recent_categories)
        ? rec.recent_categories.filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0,
          )
        : [];
    }
    if (batch.length < pageSize) break;
  }

  guests.sort((a, b) => {
    const aTime = Date.parse(a.lastSignInAt || a.createdAt || "") || 0;
    const bTime = Date.parse(b.lastSignInAt || b.createdAt || "") || 0;
    return bTime - aTime;
  });

  return guests;
}
