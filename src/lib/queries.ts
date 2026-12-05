/**
 * Admin data access facade.
 * Default: Supabase service role (ADMIN_DATA_BACKEND=supabase|unset).
 * Escape hatch: ADMIN_DATA_BACKEND=firebase for legacy Firestore reads.
 * Guests list anonymous Supabase Auth users + guest_sessions.
 */
import "server-only";

import { useSupabaseData } from "./supabaseAdmin";
import * as firebase from "./queriesFirebase";
import * as supabase from "./supabaseQueries";

export type { ItemDropoffFilter, ItemListFilters, ItemStatus } from "./itemFilters";
export {
  ITEM_STATUS_LABELS,
  ITEM_STATUSES,
  isItemDropoffFilter,
  isItemStatus,
} from "./itemFilters";

export type {
  PageResult,
  Kpis,
  UserRow,
  ItemRow,
  TransactionStatus,
  TransactionRow,
  TransactionFilter,
  TransactionRowWithLocation,
  ClaimRow,
  PointsTransactionType,
  PointsTransactionRow,
  WishlistRow,
  WishlistRowWithUser,
  GuestUserRow,
} from "./supabaseQueries";

export type { UserSortDir, UserSortKey } from "./userSort";
export {
  USERS_PAGE_SIZE,
  defaultUserSortDir,
  nextUserSortDir,
  parseUserSort,
  parseUserSortDir,
  sortUsers,
} from "./userSort";

export async function getUsersCount() {
  return useSupabaseData()
    ? supabase.getUsersCount()
    : firebase.getUsersCount();
}

export async function getItemsCount(
  ...args: Parameters<typeof supabase.getItemsCount>
) {
  return useSupabaseData()
    ? supabase.getItemsCount(...args)
    : firebase.getItemsCount(...args);
}

export async function getWishlistCount() {
  return useSupabaseData()
    ? supabase.getWishlistCount()
    : firebase.getWishlistCount();
}

export async function getKpis() {
  return useSupabaseData() ? supabase.getKpis() : firebase.getKpis();
}

export async function searchUsers(
  ...args: Parameters<typeof supabase.searchUsers>
) {
  return useSupabaseData()
    ? supabase.searchUsers(...args)
    : firebase.searchUsers(...args);
}

export async function getUserById(
  ...args: Parameters<typeof supabase.getUserById>
) {
  return useSupabaseData()
    ? supabase.getUserById(...args)
    : firebase.getUserById(...args);
}

export async function getUsersPage(
  ...args: Parameters<typeof supabase.getUsersPage>
) {
  return useSupabaseData()
    ? supabase.getUsersPage(...args)
    : firebase.getUsersPage(...args);
}

export async function searchItems(
  ...args: Parameters<typeof supabase.searchItems>
) {
  return useSupabaseData()
    ? supabase.searchItems(...args)
    : firebase.searchItems(...args);
}

export async function getItemById(
  ...args: Parameters<typeof supabase.getItemById>
) {
  return useSupabaseData()
    ? supabase.getItemById(...args)
    : firebase.getItemById(...args);
}

export async function getItemsPage(
  ...args: Parameters<typeof supabase.getItemsPage>
) {
  return useSupabaseData()
    ? supabase.getItemsPage(...args)
    : firebase.getItemsPage(...args);
}

export async function getItemsBrowse(
  ...args: Parameters<typeof supabase.getItemsBrowse>
) {
  return useSupabaseData()
    ? supabase.getItemsBrowse(...args)
    : firebase.getItemsBrowse(...args);
}

export async function getItemsForOwner(
  ...args: Parameters<typeof supabase.getItemsForOwner>
) {
  return useSupabaseData()
    ? supabase.getItemsForOwner(...args)
    : firebase.getItemsForOwner(...args);
}

export async function getTransactions(
  ...args: Parameters<typeof supabase.getTransactions>
) {
  return useSupabaseData()
    ? supabase.getTransactions(...args)
    : firebase.getTransactions(...args);
}

export async function enrichTransactionsWithLocations(
  rows: supabase.TransactionRow[],
) {
  if (useSupabaseData()) {
    return supabase.enrichTransactionsWithLocations(rows);
  }
  return firebase.enrichTransactionsWithLocations(
    rows as unknown as firebase.TransactionRow[],
  ) as unknown as supabase.TransactionRowWithLocation[];
}

export async function getTransactionsAsBorrower(
  ...args: Parameters<typeof supabase.getTransactionsAsBorrower>
) {
  return useSupabaseData()
    ? supabase.getTransactionsAsBorrower(...args)
    : firebase.getTransactionsAsBorrower(...args);
}

export async function getTransactionsAsOwner(
  ...args: Parameters<typeof supabase.getTransactionsAsOwner>
) {
  return useSupabaseData()
    ? supabase.getTransactionsAsOwner(...args)
    : firebase.getTransactionsAsOwner(...args);
}

export async function getTransactionsForItem(
  ...args: Parameters<typeof supabase.getTransactionsForItem>
) {
  return useSupabaseData()
    ? supabase.getTransactionsForItem(...args)
    : firebase.getTransactionsForItem(...args);
}

export async function getClaims() {
  return useSupabaseData() ? supabase.getClaims() : firebase.getClaims();
}

export async function getClaimsForUser(
  ...args: Parameters<typeof supabase.getClaimsForUser>
) {
  return useSupabaseData()
    ? supabase.getClaimsForUser(...args)
    : firebase.getClaimsForUser(...args);
}

export async function getClaimsForItem(
  ...args: Parameters<typeof supabase.getClaimsForItem>
) {
  return useSupabaseData()
    ? supabase.getClaimsForItem(...args)
    : firebase.getClaimsForItem(...args);
}

export async function getPointsTransactionsForUser(
  ...args: Parameters<typeof supabase.getPointsTransactionsForUser>
) {
  return useSupabaseData()
    ? supabase.getPointsTransactionsForUser(...args)
    : firebase.getPointsTransactionsForUser(...args);
}

export async function getWishlistPage(
  ...args: Parameters<typeof supabase.getWishlistPage>
) {
  return useSupabaseData()
    ? supabase.getWishlistPage(...args)
    : firebase.getWishlistPage(...args);
}

export async function enrichWishlistWithUsers(
  ...args: Parameters<typeof supabase.enrichWishlistWithUsers>
) {
  return useSupabaseData()
    ? supabase.enrichWishlistWithUsers(...args)
    : firebase.enrichWishlistWithUsers(...args);
}

export async function getGuestUsers() {
  return useSupabaseData()
    ? supabase.getGuestUsers()
    : firebase.getGuestUsers();
}
