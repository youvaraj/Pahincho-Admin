import 'server-only';

import type {
  DocumentData,
  Query,
  QueryDocumentSnapshot,
  Timestamp,
} from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from './firebaseAdmin';
import { formatCategoryPath, readCategoryIds } from './categoryPath';
import type { ItemListFilters } from './itemFilters';
import { haversineMiles, type LocationFields } from './geo';

export type { ItemDropoffFilter, ItemListFilters, ItemStatus } from './itemFilters';
export {
  ITEM_STATUS_LABELS,
  ITEM_STATUSES,
  isItemDropoffFilter,
  isItemStatus,
} from './itemFilters';

function toIso(value: unknown): string | null {
  const ts = value as Timestamp | undefined;
  return ts && typeof ts.toDate === 'function'
    ? ts.toDate().toISOString()
    : null;
}

function readTrimmedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Profile location first (`users.location`), then billing address (`users.address`). */
function readUserPlace(d: DocumentData): {
  city: string | null;
  state: string | null;
  zipCode: string | null;
} {
  const loc = d.location && typeof d.location === 'object' ? d.location : {};
  const addr = d.address && typeof d.address === 'object' ? d.address : {};
  return {
    city: readTrimmedString(loc.city) ?? readTrimmedString(addr.city),
    state: readTrimmedString(loc.state) ?? readTrimmedString(addr.state),
    zipCode:
      readTrimmedString(loc.zipCode) ??
      readTrimmedString(addr.zip) ??
      readTrimmedString(addr.zipCode),
  };
}

function readLatLng(loc: unknown): {
  latitude: number | null;
  longitude: number | null;
} {
  if (!loc || typeof loc !== 'object') {
    return { latitude: null, longitude: null };
  }
  const o = loc as Record<string, unknown>;
  return {
    latitude: typeof o.latitude === 'number' ? o.latitude : null,
    longitude: typeof o.longitude === 'number' ? o.longitude : null,
  };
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

function readItemPlace(d: DocumentData): GeoPlace {
  const loc = d.location && typeof d.location === 'object' ? d.location : {};
  return {
    city: readTrimmedString((loc as DocumentData).city),
    zipCode: readTrimmedString((loc as DocumentData).zipCode),
    ...readLatLng(loc),
  };
}

function readRequesterPlace(d: DocumentData): GeoPlace {
  const named = readUserPlace(d);
  return {
    city: named.city,
    zipCode: named.zipCode,
    ...readLatLng(d.location),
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

async function loadPlacesById(
  collection: string,
  ids: string[],
  read: (d: DocumentData) => GeoPlace,
): Promise<Map<string, GeoPlace>> {
  const out = new Map<string, GeoPlace>();
  if (ids.length === 0) return out;
  const db = getAdminDb();
  const snaps = await db.getAll(
    ...ids.map((id) => db.collection(collection).doc(id)),
  );
  for (const snap of snaps) {
    if (!snap.exists) continue;
    out.set(snap.id, read(snap.data()!));
  }
  return out;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** Firestore's prefix-range trick: `` sorts after virtually every real character. */
function prefixRange(field: string, value: string) {
  return { field, from: value, to: value + '' };
}

async function count(query: Query): Promise<number> {
  const snap = await query.count().get();
  return snap.data().count;
}

export type PageResult<T> = { rows: T[]; nextCursor: string | null };

/**
 * Cursor-based pagination (Firestore `startAfter`) for the unfiltered browse view —
 * offset pagination isn't viable at scale since Firestore would have to read and
 * discard every prior doc. `cursorId` is the last-seen doc's id; we re-fetch that doc
 * to get a snapshot `startAfter` can use for the same `orderBy` field.
 */
async function getPage<T>(
  collection: string,
  orderByField: string,
  toRow: (doc: QueryDocumentSnapshot<DocumentData>) => T,
  cursorId: string | undefined,
  limitN: number,
): Promise<PageResult<T>> {
  const db = getAdminDb();
  let query = db
    .collection(collection)
    .orderBy(orderByField, 'desc')
    .limit(limitN) as Query<DocumentData>;

  if (cursorId) {
    const cursorDoc = await db.collection(collection).doc(cursorId).get();
    if (cursorDoc.exists) query = query.startAfter(cursorDoc);
  }

  const snap = await query.get();
  const rows = snap.docs.map(toRow);
  const nextCursor =
    snap.docs.length === limitN ? snap.docs[snap.docs.length - 1].id : null;
  return { rows, nextCursor };
}

/** Cheap server-side aggregation count (no docs fetched) — for page-header totals. */
export async function getUsersCount(): Promise<number> {
  return count(getAdminDb().collection('users'));
}

function matchesItemFilters(
  item: ItemRow,
  filters: ItemListFilters = {},
): boolean {
  if (filters.status && filters.status !== 'all' && item.status !== filters.status) {
    return false;
  }
  if (filters.dropoff === 'yes' && !item.ownerWillingToDropoff) return false;
  if (filters.dropoff === 'no' && item.ownerWillingToDropoff) return false;
  return true;
}

function itemListFiltersActive(filters: ItemListFilters = {}): boolean {
  return (
    (!!filters.status && filters.status !== 'all') ||
    filters.dropoff === 'yes' ||
    filters.dropoff === 'no'
  );
}

function paginateItemRows(
  rows: ItemRow[],
  cursorId: string | undefined,
  limitN: number,
): PageResult<ItemRow> {
  const sorted = [...rows].sort((a, b) =>
    (b.listedAt ?? '').localeCompare(a.listedAt ?? ''),
  );
  let start = 0;
  if (cursorId) {
    const idx = sorted.findIndex((row) => row.itemId === cursorId);
    start = idx >= 0 ? idx + 1 : 0;
  }
  const page = sorted.slice(start, start + limitN);
  const nextCursor =
    start + page.length < sorted.length
      ? (page[page.length - 1]?.itemId ?? null)
      : null;
  return { rows: page, nextCursor };
}

/**
 * Single-field equality only (auto-indexed). A second filter is applied in
 * memory so we never need composite (status, listedAt) indexes.
 */
async function loadItemsMatchingFilters(
  filters: ItemListFilters,
): Promise<ItemRow[]> {
  const db = getAdminDb();
  let query: Query<DocumentData> = db.collection('items');
  if (filters.status && filters.status !== 'all') {
    query = query.where('status', '==', filters.status);
  } else if (filters.dropoff === 'yes') {
    query = query.where('ownerWillingToDropoff', '==', true);
  } else if (filters.dropoff === 'no') {
    query = query.where('ownerWillingToDropoff', '==', false);
  }
  const snap = await query.get();
  return snap.docs
    .map(toItemRow)
    .filter((row) => matchesItemFilters(row, filters));
}

/** Newest-first listedAt scan, keeping rows that match filters. */
async function scanListedItems(
  filters: ItemListFilters,
  cursorId: string | undefined,
  limitN: number,
): Promise<PageResult<ItemRow>> {
  const matched: ItemRow[] = [];
  let cursor = cursorId;
  for (let i = 0; i < 40 && matched.length < limitN; i++) {
    const page = await getPage('items', 'listedAt', toItemRow, cursor, 50);
    if (page.rows.length === 0) break;
    for (const row of page.rows) {
      if (!matchesItemFilters(row, filters)) continue;
      matched.push(row);
      if (matched.length === limitN) {
        return { rows: matched, nextCursor: row.itemId };
      }
    }
    if (page.nextCursor == null) {
      return { rows: matched, nextCursor: null };
    }
    cursor = page.nextCursor;
  }
  return { rows: matched, nextCursor: matched.length === limitN ? matched[matched.length - 1]?.itemId ?? null : null };
}

export async function getItemsCount(
  filters: ItemListFilters = {},
): Promise<number> {
  const db = getAdminDb();
  if (!itemListFiltersActive(filters)) {
    return count(db.collection('items'));
  }
  if (filters.status && filters.status !== 'all' && (!filters.dropoff || filters.dropoff === 'all')) {
    return count(db.collection('items').where('status', '==', filters.status));
  }
  if (filters.dropoff === 'yes' && (!filters.status || filters.status === 'all')) {
    return count(db.collection('items').where('ownerWillingToDropoff', '==', true));
  }
  if (filters.dropoff === 'no' && (!filters.status || filters.status === 'all')) {
    const [total, yes] = await Promise.all([
      count(db.collection('items')),
      count(db.collection('items').where('ownerWillingToDropoff', '==', true)),
    ]);
    return Math.max(0, total - yes);
  }
  return (await loadItemsMatchingFilters(filters)).length;
}

export async function getWishlistCount(): Promise<number> {
  return count(getAdminDb().collection('wishlist'));
}

/**
 * Penalty.status only ever has "pending" | "paid" | "escalated" written in practice
 * (confirmed against the Pahincho1 app source) — "pending_payment"/"disputed" are
 * declared in the type but never actually persisted. A live dispute shows up as
 * `disputedAt` being set instead. So "open" penalties = escalated OR disputed,
 * fetched as two queries and de-duped (Firestore has no native OR).
 */
async function getOpenPenaltyDocs(
  limitN: number,
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const [escalatedSnap, disputedSnap] = await Promise.all([
    getAdminDb()
      .collection('penalties')
      .where('status', '==', 'escalated')
      .limit(limitN)
      .get(),
    getAdminDb()
      .collection('penalties')
      .where('disputedAt', '!=', null)
      .limit(limitN)
      .get(),
  ]);
  const byId = new Map<string, QueryDocumentSnapshot<DocumentData>>();
  for (const doc of [...escalatedSnap.docs, ...disputedSnap.docs])
    byId.set(doc.id, doc);
  return Array.from(byId.values());
}

async function getActiveRentalDocs(
  limitN: number,
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const snap = await getAdminDb()
    .collection('transactions')
    .where('status', '==', 'active_rental')
    .limit(limitN)
    .get();
  return snap.docs;
}

function isDocOverdue(doc: QueryDocumentSnapshot<DocumentData>): boolean {
  const due = doc.data().currentDueDate as Timestamp | undefined;
  return !!due && typeof due.toDate === 'function' && due.toDate() < new Date();
}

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
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    newUsers7d,
    newUsers30d,
    totalItems,
    newItems7d,
    newItems30d,
    totalTransactions,
    frozenAccounts,
    openPenaltyDocs,
    disputedRequests,
    activeRentalDocs,
    itemsGiven,
    itemsBorrowed,
  ] = await Promise.all([
    count(getAdminDb().collection('users')),
    count(
      getAdminDb().collection('users').where('createdAt', '>=', sevenDaysAgo),
    ),
    count(
      getAdminDb().collection('users').where('createdAt', '>=', thirtyDaysAgo),
    ),
    count(getAdminDb().collection('items')),
    count(
      getAdminDb().collection('items').where('listedAt', '>=', sevenDaysAgo),
    ),
    count(
      getAdminDb().collection('items').where('listedAt', '>=', thirtyDaysAgo),
    ),
    count(getAdminDb().collection('transactions')),
    count(
      getAdminDb().collection('users').where('isAccountFrozen', '==', true),
    ),
    getOpenPenaltyDocs(200),
    count(
      getAdminDb()
        .collection('requests')
        .where('status', 'in', ['disputed', 'escalated']),
    ),
    getActiveRentalDocs(500),
    count(getAdminDb().collection('items').where('status', '==', 'given')),
    count(getAdminDb().collection('items').where('status', '==', 'rented')),
  ]);

  return {
    totalUsers,
    newUsers7d,
    newUsers30d,
    totalItems,
    newItems7d,
    newItems30d,
    totalTransactions,
    openClaims: openPenaltyDocs.length + disputedRequests,
    frozenAccounts,
    overdueRentals: activeRentalDocs.filter(isDocOverdue).length,
    itemsGiven,
    itemsBorrowed,
  };
}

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
  /** From users.location (profile), then users.address (billing). */
  city: string | null;
  state: string | null;
  zipCode: string | null;
};

function toUserRow(doc: QueryDocumentSnapshot<DocumentData>): UserRow {
  const d = doc.data();
  const place = readUserPlace(d);
  return {
    userId: doc.id,
    firstName: d.firstName ?? '',
    lastName: d.lastName ?? '',
    email: d.email ?? '',
    accountStatus: d.accountStatus ?? 'unknown',
    isAccountFrozen: !!d.isAccountFrozen,
    unresolvedPenaltyAmount: d.unresolvedPenaltyAmount ?? 0,
    listedItemCount: d.listedItemCount ?? 0,
    borrowedItemCount: d.borrowedItemCount ?? 0,
    points: d.points ?? 0,
    rating: d.rating ?? 0,
    createdAt: toIso(d.createdAt),
    lastSignInAt: toIso(d.lastSignInAt) ?? toIso(d.lastLoginAt),
    city: place.city,
    state: place.state,
    zipCode: place.zipCode,
  };
}

/**
 * Search by email, first name, or last name (prefix match — Firestore range queries
 * can't do substring/full-text search), falling back to an exact userId lookup.
 * Name fields aren't stored lowercase, so both the as-typed and capitalized casing
 * are tried for firstName/lastName.
 */
export async function searchUsers(term: string): Promise<UserRow[]> {
  const trimmed = term.trim();
  const db = getAdminDb();

  if (!trimmed) {
    const snap = await db
      .collection('users')
      .orderBy('createdAt', 'desc')
      .limit(25)
      .get();
    return snap.docs.map(toUserRow);
  }

  const capitalized = capitalize(trimmed);
  const ranges = [
    prefixRange('email', trimmed.toLowerCase()),
    prefixRange('firstName', trimmed),
    prefixRange('firstName', capitalized),
    prefixRange('lastName', trimmed),
    prefixRange('lastName', capitalized),
  ];

  const snaps = await Promise.all(
    ranges.map((r) =>
      db
        .collection('users')
        .where(r.field, '>=', r.from)
        .where(r.field, '<=', r.to)
        .limit(25)
        .get(),
    ),
  );

  const byId = new Map<string, UserRow>();
  for (const snap of snaps) {
    for (const doc of snap.docs) byId.set(doc.id, toUserRow(doc));
  }
  if (byId.size > 0) return Array.from(byId.values()).slice(0, 25);

  const doc = await db.collection('users').doc(trimmed).get();
  return doc.exists
    ? [toUserRow(doc as QueryDocumentSnapshot<DocumentData>)]
    : [];
}

export async function getUserById(userId: string): Promise<UserRow | null> {
  const doc = await getAdminDb().collection('users').doc(userId).get();
  return doc.exists
    ? toUserRow(doc as QueryDocumentSnapshot<DocumentData>)
    : null;
}

/** Paginated, unfiltered browse of the users collection (see `getPage`). */
export async function getUsersPage(
  query: { cursorId?: string; limit?: number } | string = {},
): Promise<PageResult<UserRow>> {
  const opts = typeof query === 'string' ? { cursorId: query } : query;
  return getPage('users', 'createdAt', toUserRow, opts.cursorId, opts.limit ?? 25);
}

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
  /** First usable http(s) photo from the item's `imageUrls` array, if any. */
  imageUrl: string | null;
  categoryId: string | null;
  subcategoryId: string | null;
  subsubcategoryId: string | null;
  /** Resolved display path: Category › Subcategory › Sub-subcategory */
  categoryPath: string | null;
  /** Owner opted in at listing to possibly drop the item off. */
  ownerWillingToDropoff: boolean;
  /** From item.location.zipCode when set at listing. */
  zipCode: string | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  locationGeohash: string | null;
};

function firstImageUrl(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    if (typeof entry === 'string' && /^https?:\/\//i.test(entry)) return entry;
  }
  return null;
}

function toItemRow(doc: QueryDocumentSnapshot<DocumentData>): ItemRow {
  const d = doc.data();
  const categoryIds = readCategoryIds(d as Record<string, unknown>);
  return {
    itemId: doc.id,
    title: d.title ?? '',
    description: d.description ?? '',
    condition: d.condition ?? 'unknown',
    estimatedValue: d.estimatedValue ?? 0,
    ownerId: d.ownerId ?? '',
    status: d.status ?? 'unknown',
    pointsToAcquire: d.pointsToAcquire ?? 0,
    pointsToRent: d.pointsToRent ?? 0,
    currentBorrowerId: d.currentBorrowerId ?? null,
    listedAt: toIso(d.listedAt),
    imageUrl: firstImageUrl(d.imageUrls),
    categoryId: categoryIds.categoryId,
    subcategoryId: categoryIds.subcategoryId,
    subsubcategoryId: categoryIds.subsubcategoryId,
    categoryPath: formatCategoryPath(categoryIds),
    ownerWillingToDropoff: d.ownerWillingToDropoff === true,
    zipCode:
      typeof d.location?.zipCode === 'string' && d.location.zipCode.trim()
        ? d.location.zipCode.trim()
        : null,
    locationLatitude:
      typeof d.location?.latitude === 'number' ? d.location.latitude : null,
    locationLongitude:
      typeof d.location?.longitude === 'number' ? d.location.longitude : null,
    locationGeohash:
      typeof d.location?.geohash === 'string' && d.location.geohash.trim()
        ? d.location.geohash.trim()
        : null,
  };
}

/**
 * Search by title prefix, then itemId, then owner userId; if none of those hit, fall
 * back to an in-memory substring scan (title + description) over the most recent 300
 * items. Firestore range queries only support prefix matching, so this is the
 * pragmatic way to cover "search by description" at the current catalog size — move
 * to Algolia/Typesense if the catalog grows past a few thousand items.
 */
export async function searchItems(
  term: string,
  filters: ItemListFilters = {},
): Promise<ItemRow[]> {
  const trimmed = term.trim();
  const db = getAdminDb();

  const apply = (rows: ItemRow[]) =>
    rows.filter((item) => matchesItemFilters(item, filters)).slice(0, 25);

  if (!trimmed) {
    const snap = await db
      .collection('items')
      .orderBy('listedAt', 'desc')
      .limit(25)
      .get();
    return apply(snap.docs.map(toItemRow));
  }

  const titleRange = prefixRange('title', trimmed);
  const titleSnap = await db
    .collection('items')
    .where('title', '>=', titleRange.from)
    .where('title', '<=', titleRange.to)
    .limit(25)
    .get();
  if (!titleSnap.empty) return apply(titleSnap.docs.map(toItemRow));

  const byId = await db.collection('items').doc(trimmed).get();
  if (byId.exists)
    return apply([toItemRow(byId as QueryDocumentSnapshot<DocumentData>)]);

  const byOwner = await db
    .collection('items')
    .where('ownerId', '==', trimmed)
    .limit(25)
    .get();
  if (!byOwner.empty) return apply(byOwner.docs.map(toItemRow));

  const lower = trimmed.toLowerCase();
  const recentSnap = await db
    .collection('items')
    .orderBy('listedAt', 'desc')
    .limit(300)
    .get();
  return apply(
    recentSnap.docs
      .map(toItemRow)
      .filter(
        (item) =>
          item.title.toLowerCase().includes(lower) ||
          item.description.toLowerCase().includes(lower),
      ),
  );
}

export async function getItemById(itemId: string): Promise<ItemRow | null> {
  const doc = await getAdminDb().collection('items').doc(itemId).get();
  return doc.exists
    ? toItemRow(doc as QueryDocumentSnapshot<DocumentData>)
    : null;
}

/**
 * Paginated browse of `items`, newest `listedAt` first.
 *
 * Unfiltered: `orderBy(listedAt)` + cursor (single-field index).
 * Filtered: one equality (`status` or drop-off yes) — those are auto-indexed —
 * then any second filter + listedAt sort happen in memory. Drop-off "no" alone
 * walks the existing listedAt pages because that set is most of the catalog.
 * This avoids composite indexes that are not deployed on the items collection.
 */
export async function getItemsPage(
  cursorId?: string,
  limitN = 25,
  filters: ItemListFilters = {},
): Promise<PageResult<ItemRow>> {
  if (!itemListFiltersActive(filters)) {
    return getPage('items', 'listedAt', toItemRow, cursorId, limitN);
  }
  if (filters.dropoff === 'no' && (!filters.status || filters.status === 'all')) {
    return scanListedItems(filters, cursorId, limitN);
  }
  const all = await loadItemsMatchingFilters(filters);
  return paginateItemRows(all, cursorId, limitN);
}

/** One fetch for the items list: page rows plus the matching total. */
export async function getItemsBrowse(
  cursorId: string | undefined,
  filters: ItemListFilters = {},
  limitN = 25,
): Promise<PageResult<ItemRow> & { total: number }> {
  if (!itemListFiltersActive(filters)) {
    const [total, page] = await Promise.all([
      count(getAdminDb().collection('items')),
      getPage('items', 'listedAt', toItemRow, cursorId, limitN),
    ]);
    return { ...page, total };
  }
  if (filters.dropoff === 'no' && (!filters.status || filters.status === 'all')) {
    const db = getAdminDb();
    const [total, yes, page] = await Promise.all([
      count(db.collection('items')),
      count(db.collection('items').where('ownerWillingToDropoff', '==', true)),
      scanListedItems(filters, cursorId, limitN),
    ]);
    return { ...page, total: Math.max(0, total - yes) };
  }
  const all = await loadItemsMatchingFilters(filters);
  return { ...paginateItemRows(all, cursorId, limitN), total: all.length };
}

export async function getItemsForOwner(
  userId: string,
  limitN = 50,
): Promise<ItemRow[]> {
  const snap = await getAdminDb()
    .collection('items')
    .where('ownerId', '==', userId)
    .limit(limitN)
    .get();
  return snap.docs
    .map(toItemRow)
    .sort((a, b) => (b.listedAt ?? '').localeCompare(a.listedAt ?? ''));
}

export type TransactionStatus =
  | 'pending_approval'
  | 'pending_pickup'
  | 'active_pickup'
  | 'active_rental'
  | 'pending_return'
  | 'completed_get'
  | 'completed_return_on_time'
  | 'completed_return_late'
  | 'voided'
  | 'defaulted_lost'
  | 'defaulted_lost_by_borrower'
  | 'defaulted_damaged_by_borrower'
  | 'defaulted_not_returned'
  | 'disputed'
  | 'escalated';

export type TransactionRow = {
  transactionId: string;
  itemId: string;
  ownerId: string;
  borrowerId: string;
  transactionType: 'get' | 'borrow';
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

function toTransactionRow(
  doc: QueryDocumentSnapshot<DocumentData>,
): TransactionRow {
  const d = doc.data();
  return {
    transactionId: doc.id,
    itemId: d.itemId ?? '',
    ownerId: d.ownerId ?? '',
    borrowerId: d.borrowerId ?? '',
    transactionType: d.transactionType ?? 'borrow',
    status: d.status ?? 'pending_approval',
    pointsExchanged: d.pointsExchanged ?? 0,
    pickupDate: toIso(d.pickupDate),
    currentDueDate: toIso(d.currentDueDate),
    returnedDate: toIso(d.returnedDate),
    completionDate: toIso(d.completionDate),
    createdAt: toIso(d.createdAt),
    collateralHeld: d.collateralHeld ?? 0,
    collateralRefunded: !!d.collateralRefunded,
    lateFeePoints: d.lateFeePoints ?? 0,
    extensionCount: d.extensionCount ?? 0,
    penaltyReason: d.penaltyReason ?? null,
    disputeReason: d.disputeDetails?.disputeReason ?? null,
    borrowerRating: d.borrowerRating ?? null,
    ownerRating: d.ownerRating ?? null,
  };
}

const TRANSACTION_STATUS_GROUPS = {
  active: [
    'pending_approval',
    'pending_pickup',
    'active_pickup',
    'active_rental',
  ],
  completed: [
    'completed_get',
    'completed_return_on_time',
    'completed_return_late',
  ],
  disputed: ['disputed', 'escalated'],
} as const;

export type TransactionFilter =
  | 'all'
  | 'active'
  | 'overdue'
  | 'completed'
  | 'disputed';

/**
 * Real server-side ordering + `startAfter` cursor for every filter, so paging stays
 * cheap no matter how large the `transactions` collection grows — never fetch-then-
 * sort-in-memory across the whole collection. This does mean "active"/"completed"/
 * "disputed" (status `in` + orderBy createdAt) and "overdue" (status == + currentDueDate
 * range + orderBy currentDueDate) need one composite index each — Firestore surfaces a
 * direct console link the first time each shape runs; that's a normal one-time setup
 * step, not a bug. "all" needs no index (single-field orderBy).
 */
export async function getTransactions(
  filter: TransactionFilter,
  cursorId?: string,
  limitN = 25,
): Promise<PageResult<TransactionRow>> {
  const db = getAdminDb();
  const transactions = db.collection('transactions');

  let query: Query<DocumentData>;
  if (filter === 'overdue') {
    query = transactions
      .where('status', '==', 'active_rental')
      .where('currentDueDate', '<', new Date())
      .orderBy('currentDueDate', 'asc')
      .limit(limitN);
  } else if (filter === 'all') {
    query = transactions.orderBy('createdAt', 'desc').limit(limitN);
  } else {
    query = transactions
      .where('status', 'in', TRANSACTION_STATUS_GROUPS[filter])
      .orderBy('createdAt', 'desc')
      .limit(limitN);
  }

  if (cursorId) {
    const cursorDoc = await transactions.doc(cursorId).get();
    if (cursorDoc.exists) query = query.startAfter(cursorDoc);
  }

  const snap = await query.get();
  const rows = snap.docs.map(toTransactionRow);
  const nextCursor =
    snap.docs.length === limitN ? snap.docs[snap.docs.length - 1].id : null;
  return { rows, nextCursor };
}

export type TransactionRowWithLocation = TransactionRow & LocationFields;

/**
 * Batch-load item + requester profile locations for a page of transactions
 * (two getAll round-trips, not per-row). Distance is haversine miles when
 * both sides have coordinates.
 */
export async function enrichTransactionsWithLocations(
  rows: TransactionRow[],
): Promise<TransactionRowWithLocation[]> {
  const itemIds = [...new Set(rows.map((r) => r.itemId).filter(Boolean))];
  const requesterIds = [...new Set(rows.map((r) => r.borrowerId).filter(Boolean))];
  const [itemById, requesterById] = await Promise.all([
    loadPlacesById('items', itemIds, readItemPlace),
    loadPlacesById('users', requesterIds, readRequesterPlace),
  ]);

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
  const snap = await getAdminDb()
    .collection('transactions')
    .where('borrowerId', '==', userId)
    .limit(limitN)
    .get();
  return snap.docs
    .map(toTransactionRow)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function getTransactionsAsOwner(
  userId: string,
  limitN = 50,
): Promise<TransactionRow[]> {
  const snap = await getAdminDb()
    .collection('transactions')
    .where('ownerId', '==', userId)
    .limit(limitN)
    .get();
  return snap.docs
    .map(toTransactionRow)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function getTransactionsForItem(
  itemId: string,
  limitN = 50,
): Promise<TransactionRow[]> {
  const snap = await getAdminDb()
    .collection('transactions')
    .where('itemId', '==', itemId)
    .limit(limitN)
    .get();
  return snap.docs
    .map(toTransactionRow)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export type ClaimRow = {
  id: string;
  kind: 'penalty' | 'request' | 'transaction';
  status: string;
  userId: string | null;
  relatedUserIds: string[];
  itemId: string | null;
  transactionId: string | null;
  reason: string | null;
  amount: number | null;
  createdAt: string | null;
};

/** Merges open penalties, disputed/escalated requests, and disputed/escalated transactions into one feed. */
export async function getClaims(): Promise<ClaimRow[]> {
  const [penaltyDocs, requestsSnap, transactionsSnap] = await Promise.all([
    getOpenPenaltyDocs(50),
    getAdminDb()
      .collection('requests')
      .where('status', 'in', ['disputed', 'escalated'])
      .limit(50)
      .get(),
    getAdminDb()
      .collection('transactions')
      .where('status', 'in', TRANSACTION_STATUS_GROUPS.disputed)
      .limit(50)
      .get(),
  ]);

  const penalties: ClaimRow[] = penaltyDocs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      kind: 'penalty',
      status: d.status,
      userId: d.userId ?? null,
      relatedUserIds: d.userId ? [d.userId] : [],
      itemId: d.itemId ?? null,
      transactionId: d.transactionId ?? null,
      reason: d.disputeReason ?? d.penaltyReason ?? null,
      amount: d.penaltyAmount ?? null,
      createdAt: toIso(d.createdAt),
    };
  });

  const requests: ClaimRow[] = requestsSnap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      kind: 'request',
      status: d.status,
      userId: d.fromUserId ?? null,
      relatedUserIds: [d.fromUserId, d.ownerId].filter(Boolean),
      itemId: d.itemId ?? null,
      transactionId: d.transactionId ?? null,
      reason: d.disputeDetails?.disputeReason ?? null,
      amount: null,
      createdAt: toIso(d.createdAt),
    };
  });

  const transactions: ClaimRow[] = transactionsSnap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      kind: 'transaction',
      status: d.status,
      userId: d.disputeDetails?.disputedBy ?? d.borrowerId ?? null,
      relatedUserIds: [d.ownerId, d.borrowerId].filter(Boolean),
      itemId: d.itemId ?? null,
      transactionId: doc.id,
      reason: d.disputeDetails?.disputeReason ?? null,
      amount: null,
      createdAt: toIso(d.createdAt),
    };
  });

  return [...penalties, ...requests, ...transactions].sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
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

export type PointsTransactionType =
  | 'earned'
  | 'spent'
  | 'bonus'
  | 'penalty'
  | 'refund'
  | 'purchase';

/**
 * `points_transactions` is a ledger written only by Cloud Functions (client writes
 * are denied by Firestore rules) — one doc per points-affecting event, each carrying
 * the signed `amount` and the user's running `balance` right after that event, so the
 * admin view doesn't need to recompute a running total.
 */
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

function toPointsTransactionRow(
  doc: QueryDocumentSnapshot<DocumentData>,
): PointsTransactionRow {
  const d = doc.data();
  return {
    id: doc.id,
    type: d.type ?? 'earned',
    category: d.category ?? 'other',
    amount: d.amount ?? 0,
    balance: d.balance ?? 0,
    description: d.description ?? '',
    relatedItemId: d.relatedItemId ?? null,
    relatedItemTitle: d.relatedItemTitle ?? null,
    otherPartyUserId: d.otherPartyUserId ?? null,
    otherPartyName: d.otherPartyName ?? null,
    createdAt: toIso(d.createdAt),
  };
}

export async function getPointsTransactionsForUser(
  userId: string,
  limitN = 100,
): Promise<PointsTransactionRow[]> {
  const snap = await getAdminDb()
    .collection('points_transactions')
    .where('userId', '==', userId)
    .limit(limitN)
    .get();
  return snap.docs
    .map(toPointsTransactionRow)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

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

function toWishlistRow(doc: QueryDocumentSnapshot<DocumentData>): WishlistRow {
  const d = doc.data();
  const notifiedItemIds = Array.isArray(d.notifiedItemIds)
    ? d.notifiedItemIds.filter((id: unknown): id is string => typeof id === 'string')
    : [];
  const matchedItemId =
    typeof d.matchedItemId === 'string' && d.matchedItemId.trim()
      ? d.matchedItemId
      : null;
  return {
    wishlistId: doc.id,
    userId: d.userId ?? '',
    itemTitle: d.itemTitle ?? '',
    description: typeof d.description === 'string' ? d.description : null,
    priority: d.priority ?? 'medium',
    status: d.status ?? 'active',
    createdAt: toIso(d.createdAt),
    matchedItemId,
    matchedItemTitle:
      typeof d.matchedItemTitle === 'string' ? d.matchedItemTitle : null,
    matchedAt: toIso(d.matchedAt),
    notifiedItemIds,
    notifiedAt: toIso(d.lastNotified) ?? toIso(d.matchedAt),
    notificationSent: matchedItemId
      ? notifiedItemIds.includes(matchedItemId)
      : notifiedItemIds.length > 0,
    notificationRead: null,
  };
}

export async function getWishlistPage(
  cursorId?: string,
  limitN = 25,
): Promise<PageResult<WishlistRow>> {
  return getPage('wishlist', 'createdAt', toWishlistRow, cursorId, limitN);
}

/** Batch-load poster names for the current wishlist page (one round-trip). */
export async function enrichWishlistWithUsers(
  rows: WishlistRow[],
): Promise<WishlistRowWithUser[]> {
  const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean))];
  const userById = new Map<
    string,
    { firstName: string; lastName: string; email: string }
  >();

  if (userIds.length > 0) {
    const db = getAdminDb();
    const refs = userIds.map((id) => db.collection('users').doc(id));
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const d = snap.data()!;
      userById.set(snap.id, {
        firstName: d.firstName ?? '',
        lastName: d.lastName ?? '',
        email: d.email ?? '',
      });
    }
  }

  return rows.map((row) => {
    const user = userById.get(row.userId);
    return {
      ...row,
      userFirstName: user?.firstName ?? '',
      userLastName: user?.lastName ?? '',
      userEmail: user?.email ?? '',
    };
  });
}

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
  email?: string;
  phoneNumber?: string;
  providerData: { providerId: string }[];
}): boolean {
  return !user.email && !user.phoneNumber && user.providerData.length === 0;
}

/** Anonymous Auth logins, newest sign-in first, with city from guestSessions when the app saved one. */
export async function getGuestUsers(): Promise<GuestUserRow[]> {
  const auth = getAdminAuth();
  const guests: GuestUserRow[] = [];
  let pageToken: string | undefined;

  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) {
      if (!isAnonymousAuthUser(user)) continue;
      guests.push({
        uid: user.uid,
        createdAt: user.metadata.creationTime || null,
        lastSignInAt: user.metadata.lastSignInTime || null,
        city: null,
        state: null,
        country: null,
        locationUpdatedAt: null,
        recentSearches: [],
        recentCategories: [],
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);

  const db = getAdminDb();
  for (let i = 0; i < guests.length; i += 100) {
    const slice = guests.slice(i, i + 100);
    const snaps = await db.getAll(
      ...slice.map((guest) => db.collection('guestSessions').doc(guest.uid)),
    );
    snaps.forEach((snap, index) => {
      if (!snap.exists) return;
      const data = snap.data() ?? {};
      const guest = slice[index];
      guest.city = readTrimmedString(data.city);
      guest.state = readTrimmedString(data.state);
      guest.country = readTrimmedString(data.country);
      guest.locationUpdatedAt = toIso(data.lastSeenAt);
      guest.recentSearches = Array.isArray(data.recentSearches)
        ? data.recentSearches.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        : [];
    });
  }

  guests.sort((a, b) => {
    const aTime = Date.parse(a.lastSignInAt || a.createdAt || '') || 0;
    const bTime = Date.parse(b.lastSignInAt || b.createdAt || '') || 0;
    return bTime - aTime;
  });

  return guests;
}
