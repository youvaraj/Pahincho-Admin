import { Suspense } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import {
  getUsersCount,
  getUsersPage,
  searchUsers,
  sortUsers,
} from "@/lib/queries";
import {
  defaultUserSortDir,
  nextUserSortDir,
  parseUserSort,
  parseUserSortDir,
  type UserSortDir,
  type UserSortKey,
} from "@/lib/userSort";
import { userTone } from "@/lib/statusTone";
import { StatusBadge } from "@/components/StatusBadge";
import { SearchInput } from "@/components/SearchInput";
import { Card } from "@/components/Card";
import { Spinner } from "@/components/Spinner";
import { Pagination } from "@/components/Pagination";
import { formatTimeAgo } from "@/lib/formatTime";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const COLUMNS: { key: UserSortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "status", label: "Status" },
  { key: "listed", label: "Listed" },
  { key: "borrowed", label: "Borrowed" },
  { key: "penalty", label: "Unresolved penalty" },
  { key: "joined", label: "Joined" },
  { key: "lastLogin", label: "Last login" },
  { key: "lastSeen", label: "Last seen" },
];

function usersQuery(input: {
  q?: string;
  sort: UserSortKey;
  dir: UserSortDir;
  page?: number;
}): Record<string, string | undefined> {
  return {
    q: input.q || undefined,
    sort: input.sort !== "joined" ? input.sort : undefined,
    dir: input.dir !== defaultUserSortDir(input.sort) ? input.dir : undefined,
    page: input.page && input.page > 1 ? String(input.page) : undefined,
  };
}

function usersHref(input: {
  q?: string;
  sort: UserSortKey;
  dir: UserSortDir;
  page?: number;
}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(usersQuery(input))) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `/users?${qs}` : "/users";
}

function SortHeader({
  column,
  current,
  dir,
  q,
}: {
  column: { key: UserSortKey; label: string };
  current: UserSortKey;
  dir: UserSortDir;
  q: string;
}) {
  const active = column.key === current;
  const nextDir = nextUserSortDir(column.key, current, dir);
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ChevronUp : ChevronDown;
  return (
    <th
      className="px-4 py-3 font-medium"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <Link
        href={usersHref({ q, sort: column.key, dir: nextDir })}
        className={`inline-flex items-center gap-1 hover:text-ink-primary ${
          active ? "text-ink-primary" : "text-ink-secondary"
        }`}
        prefetch={false}
      >
        {column.label}
        <Icon size={14} strokeWidth={2} className={active ? "text-accent" : "text-ink-muted"} />
      </Link>
    </th>
  );
}

function UsersTableBody({
  users,
  sort,
  dir,
  q,
}: {
  users: Awaited<ReturnType<typeof searchUsers>>;
  sort: UserSortKey;
  dir: UserSortDir;
  q: string;
}) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border text-ink-secondary">
          <tr>
            {COLUMNS.map((column) => (
              <SortHeader
                key={column.label}
                column={column}
                current={sort}
                dir={dir}
                q={q}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.userId} className="border-b border-border last:border-0 hover:bg-page">
              <td className="px-4 py-3 font-medium">
                <Link href={`/users/${u.userId}`} className="text-accent hover:underline">
                  {u.firstName} {u.lastName}
                </Link>
              </td>
              <td className="px-4 py-3 text-ink-secondary">{u.email}</td>
              <td className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <StatusBadge tone={userTone(u.accountStatus)} label={u.accountStatus} />
                  {u.isAccountFrozen && <StatusBadge tone="warning" label="frozen" />}
                </div>
              </td>
              <td className="px-4 py-3">{u.listedItemCount}</td>
              <td className="px-4 py-3">{u.borrowedItemCount}</td>
              <td className="px-4 py-3">{u.unresolvedPenaltyAmount}</td>
              <td className="px-4 py-3 text-ink-muted">
                {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}
              </td>
              <td className="px-4 py-3 text-ink-muted">
                {u.lastSignInAt ? new Date(u.lastSignInAt).toLocaleString() : "—"}
              </td>
              <td className="px-4 py-3 text-ink-muted">
                {formatTimeAgo(u.lastSignInAt)}
              </td>
            </tr>
          ))}
          {users.length === 0 && (
            <tr>
              <td colSpan={COLUMNS.length} className="px-4 py-6 text-center text-ink-muted">
                No users found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}

async function UsersContent({
  q,
  pageNum,
  sort,
  dir,
}: {
  q: string;
  pageNum: number;
  sort: UserSortKey;
  dir: UserSortDir;
}) {
  const total = await getUsersCount();
  const extraQuery = usersQuery({ q, sort, dir });

  if (q) {
    const users = sortUsers(await searchUsers(q), sort, dir);
    return (
      <>
        <h1 className="mb-6 flex items-center gap-2 text-lg font-semibold text-ink-primary">
          Users <span className="text-ink-muted">({total.toLocaleString()})</span>
        </h1>
        <UsersTableBody users={users} sort={sort} dir={dir} q={q} />
      </>
    );
  }

  const page = await getUsersPage({ page: pageNum, sort, dir });
  return (
    <>
      <h1 className="mb-6 flex items-center gap-2 text-lg font-semibold text-ink-primary">
        Users <span className="text-ink-muted">({total.toLocaleString()})</span>
      </h1>
      <UsersTableBody users={page.rows} sort={sort} dir={dir} q={q} />
      <Pagination
        basePath="/users"
        currentPage={pageNum}
        hasPrev={pageNum > 1}
        hasNext={pageNum * 25 < total}
        extraQuery={extraQuery}
        usePageParam
      />
    </>
  );
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; sort?: string; dir?: string }>;
}) {
  const { q = "", page: pageParam, sort: sortParam, dir: dirParam } = await searchParams;
  const sort = parseUserSort(sortParam);
  const dir = parseUserSortDir(dirParam, sort);
  const pageNum = Math.max(1, parseInt(pageParam ?? "1", 10) || 1);

  return (
    <div className="w-full">
      <div className="mb-6">
        <SearchInput
          initialValue={q}
          placeholder="Search by name or email…"
          extraParams={usersQuery({ sort, dir })}
        />
      </div>
      <Suspense key={`${q}|${pageNum}|${sort}|${dir}`} fallback={<Spinner />}>
        <UsersContent q={q} pageNum={pageNum} sort={sort} dir={dir} />
      </Suspense>
    </div>
  );
}
