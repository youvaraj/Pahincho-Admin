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
  USERS_PAGE_SIZE,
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
import { PageHeader } from "@/components/PageHeader";
import { Spinner } from "@/components/Spinner";
import { Pagination } from "@/components/Pagination";
import { formatTimeAgo } from "@/lib/formatTime";
import { Card } from "@/components/Card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const COLUMNS: { key: UserSortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "status", label: "Status" },
  { key: "listed", label: "Listed" },
  { key: "borrowed", label: "Borrowed" },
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
  page,
}: {
  column: { key: UserSortKey; label: string };
  current: UserSortKey;
  dir: UserSortDir;
  q: string;
  page: number;
}) {
  const active = column.key === current;
  const nextDir = nextUserSortDir(column.key, current, dir);
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ChevronUp : ChevronDown;
  return (
    <TableHead
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <Link
        href={usersHref({ q, sort: column.key, dir: nextDir, page })}
        className={`inline-flex items-center gap-1.5 hover:text-ink-primary ${
          active ? "text-ink-primary" : "text-ink-muted"
        }`}
        prefetch={false}
      >
        {column.label}
        <Icon size={14} strokeWidth={2} className={active ? "text-primary" : "text-ink-muted"} />
      </Link>
    </TableHead>
  );
}

function UsersTableBody({
  users,
  sort,
  dir,
  q,
  page,
}: {
  users: Awaited<ReturnType<typeof searchUsers>>;
  sort: UserSortKey;
  dir: UserSortDir;
  q: string;
  page: number;
}) {
  return (
    <Card>
      <Table>
        <TableHeader className="bg-muted/40">
          <TableRow className="hover:bg-transparent">
            {COLUMNS.map((column) => (
              <SortHeader
                key={column.label}
                column={column}
                current={sort}
                dir={dir}
                q={q}
                page={page}
              />
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((u) => (
            <TableRow key={u.userId}>
              <TableCell className="font-medium">
                <Link href={`/users/${u.userId}`} className="text-primary hover:underline">
                  {u.firstName} {u.lastName}
                </Link>
              </TableCell>
              <TableCell className="text-ink-secondary">{u.email}</TableCell>
              <TableCell>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={userTone(u.accountStatus)} label={u.accountStatus} />
                  {u.isAccountFrozen && <StatusBadge tone="warning" label="frozen" />}
                </div>
              </TableCell>
              <TableCell>{u.listedItemCount}</TableCell>
              <TableCell>{u.borrowedItemCount}</TableCell>
              <TableCell className="text-ink-muted">
                {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}
              </TableCell>
              <TableCell className="text-ink-muted">
                {u.lastSignInAt ? new Date(u.lastSignInAt).toLocaleString() : "—"}
              </TableCell>
              <TableCell className="text-ink-muted">
                {formatTimeAgo(u.lastSignInAt)}
              </TableCell>
            </TableRow>
          ))}
          {users.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={COLUMNS.length} className="py-10 text-center text-ink-muted">
                No users found.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Card>
  );
}

async function UsersContent({
  q,
  pageNum,
  sort,
  dir,
  total,
}: {
  q: string;
  pageNum: number;
  sort: UserSortKey;
  dir: UserSortDir;
  total: number;
}) {
  const extraQuery = usersQuery({ q, sort, dir });

  if (q) {
    const users = sortUsers(await searchUsers(q), sort, dir);
    return <UsersTableBody users={users} sort={sort} dir={dir} q={q} page={1} />;
  }

  const page = await getUsersPage({ page: pageNum, limit: USERS_PAGE_SIZE });
  const users = sortUsers(page.rows, sort, dir);
  return (
    <>
      <UsersTableBody users={users} sort={sort} dir={dir} q={q} page={pageNum} />
      <Pagination
        basePath="/users"
        currentPage={pageNum}
        hasPrev={pageNum > 1}
        hasNext={pageNum * USERS_PAGE_SIZE < total}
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
  const total = await getUsersCount();

  return (
    <div className="w-full">
      <PageHeader
        title="Users"
        count={total}
        description="Registered accounts. Sort reorders the current page of 100."
      />
      <div className="mb-5">
        <SearchInput
          initialValue={q}
          placeholder="Search by name or email…"
          extraParams={usersQuery({ sort, dir })}
        />
      </div>
      <Suspense key={`${q}|${pageNum}|${sort}|${dir}`} fallback={<Spinner />}>
        <UsersContent q={q} pageNum={pageNum} sort={sort} dir={dir} total={total} />
      </Suspense>
    </div>
  );
}
