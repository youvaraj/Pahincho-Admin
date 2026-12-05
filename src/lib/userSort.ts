export const USER_SORT_KEYS = [
  "name",
  "email",
  "status",
  "listed",
  "borrowed",
  "penalty",
  "joined",
  "lastLogin",
  "lastSeen",
] as const;

export type UserSortKey = (typeof USER_SORT_KEYS)[number];
export type UserSortDir = "asc" | "desc";

const KEY_SET = new Set<string>(USER_SORT_KEYS);

export function isUserSortKey(value: string | undefined): value is UserSortKey {
  return !!value && KEY_SET.has(value);
}

export function parseUserSort(value: string | undefined): UserSortKey {
  return isUserSortKey(value) ? value : "joined";
}

export function defaultUserSortDir(sort: UserSortKey): UserSortDir {
  return sort === "name" || sort === "email" || sort === "status" ? "asc" : "desc";
}

export function parseUserSortDir(
  value: string | undefined,
  sort: UserSortKey,
): UserSortDir {
  if (value === "asc" || value === "desc") return value;
  return defaultUserSortDir(sort);
}

export function nextUserSortDir(sort: UserSortKey, current: UserSortKey, dir: UserSortDir): UserSortDir {
  if (sort !== current) return defaultUserSortDir(sort);
  return dir === "asc" ? "desc" : "asc";
}

type SortableUser = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  accountStatus: string;
  listedItemCount: number;
  borrowedItemCount: number;
  unresolvedPenaltyAmount: number;
  createdAt: string | null;
  lastSignInAt: string | null;
};

function nameOf(user: SortableUser): string {
  return `${user.firstName} ${user.lastName}`.trim().toLowerCase();
}

function stamp(value: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function compareValues(
  a: string | number | null,
  b: string | number | null,
): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { sensitivity: "base" });
}

export function compareUsers(
  a: SortableUser,
  b: SortableUser,
  sort: UserSortKey,
  dir: UserSortDir,
): number {
  let result = 0;
  switch (sort) {
    case "name":
      result = compareValues(nameOf(a), nameOf(b));
      break;
    case "email":
      result = compareValues(a.email, b.email);
      break;
    case "status":
      result = compareValues(a.accountStatus, b.accountStatus);
      break;
    case "listed":
      result = compareValues(a.listedItemCount, b.listedItemCount);
      break;
    case "borrowed":
      result = compareValues(a.borrowedItemCount, b.borrowedItemCount);
      break;
    case "penalty":
      result = compareValues(a.unresolvedPenaltyAmount, b.unresolvedPenaltyAmount);
      break;
    case "joined":
      result = compareValues(stamp(a.createdAt), stamp(b.createdAt));
      break;
    case "lastLogin":
    case "lastSeen":
      result = compareValues(stamp(a.lastSignInAt), stamp(b.lastSignInAt));
      break;
  }
  const ordered = dir === "asc" ? result : -result;
  return ordered || a.userId.localeCompare(b.userId);
}

export function sortUsers<T extends SortableUser>(
  rows: T[],
  sort: UserSortKey,
  dir: UserSortDir,
): T[] {
  return [...rows].sort((a, b) => compareUsers(a, b, sort, dir));
}
