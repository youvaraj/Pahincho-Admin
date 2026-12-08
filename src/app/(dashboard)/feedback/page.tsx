import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { SearchInput } from "@/components/SearchInput";
import { StatusBadge } from "@/components/StatusBadge";
import { Card } from "@/components/Card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supportMessageTone } from "@/lib/statusTone";
import {
  SUPPORT_MESSAGE_STATUSES,
  SUPPORT_MESSAGE_TYPES,
  SUPPORT_STATUS_LABELS,
  SUPPORT_TYPE_LABELS,
  countSupportMessages,
  isSupportMessageStatus,
  isSupportMessageType,
  listSupportMessages,
  type SupportMessageStatus,
  type SupportMessageType,
} from "@/lib/supportMessages";
import { setSupportMessageStatusAction } from "./actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SortDir = "asc" | "desc";

const STATUS_FILTERS: { value: SupportMessageStatus | "all"; label: string }[] = [
  { value: "new", label: "New" },
  { value: "read", label: "Read" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

const TYPE_FILTERS: { value: SupportMessageType | "all"; label: string }[] = [
  { value: "all", label: "All types" },
  ...SUPPORT_MESSAGE_TYPES.map((type) => ({
    value: type,
    label: SUPPORT_TYPE_LABELS[type],
  })),
];

function feedbackHref(input: {
  status?: SupportMessageStatus | "all";
  type?: SupportMessageType | "all";
  q?: string;
  sort?: SortDir;
}): string {
  const params = new URLSearchParams();
  // Default inbox view is "new" — only encode non-default status.
  if (input.status === "all") params.set("status", "all");
  else if (input.status && input.status !== "new") params.set("status", input.status);
  if (input.type && input.type !== "all") params.set("type", input.type);
  if (input.q?.trim()) params.set("q", input.q.trim());
  if (input.sort === "asc") params.set("sort", "asc");
  const qs = params.toString();
  return qs ? `/feedback?${qs}` : "/feedback";
}

function StatusActions({
  id,
  status,
}: {
  id: string;
  status: SupportMessageStatus;
}) {
  const next =
    status === "new"
      ? (["read", "closed"] as const)
      : status === "read"
        ? (["new", "closed"] as const)
        : (["new", "read"] as const);

  return (
    <div className="flex flex-wrap gap-1">
      {next.map((value) => (
        <form key={value} action={setSupportMessageStatusAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value={value} />
          <button
            type="submit"
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "h-7 px-2 text-xs",
            )}
          >
            {value === "new" ? "Reopen" : value === "read" ? "Mark read" : "Close"}
          </button>
        </form>
      ))}
    </div>
  );
}

export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    type?: string;
    q?: string;
    sort?: string;
  }>;
}) {
  const {
    status: statusParam,
    type: typeParam,
    q = "",
    sort: sortParam,
  } = await searchParams;

  const status: SupportMessageStatus | "all" =
    statusParam === "all"
      ? "all"
      : isSupportMessageStatus(statusParam)
        ? statusParam
        : "new";
  const type: SupportMessageType | "all" = isSupportMessageType(typeParam)
    ? typeParam
    : "all";
  const sortDir: SortDir = sortParam === "asc" ? "asc" : "desc";

  const [rows, total] = await Promise.all([
    listSupportMessages({ status, type, q, ascending: sortDir === "asc" }),
    countSupportMessages({ status, type }),
  ]);

  const nextSort: SortDir = sortDir === "desc" ? "asc" : "desc";

  return (
    <div className="w-full">
      <PageHeader
        title="Customer Feedback"
        count={total}
        description="Messages from in-app Contact us. Default view shows new items first."
      />

      <div className="mb-4 flex flex-wrap gap-1">
        {STATUS_FILTERS.map((f) => {
          const active = f.value === status;
          return (
            <Link
              key={f.value}
              href={feedbackHref({ status: f.value, type, q, sort: sortDir })}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-accent-soft text-accent"
                  : "text-ink-secondary hover:bg-page hover:text-ink-primary"
              }`}
            >
              {f.label}
            </Link>
          );
        })}
      </div>

      <div className="mb-4 flex flex-wrap gap-1">
        {TYPE_FILTERS.map((f) => {
          const active = f.value === type;
          return (
            <Link
              key={f.value}
              href={feedbackHref({ status, type: f.value, q, sort: sortDir })}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-accent-soft text-accent"
                  : "text-ink-secondary hover:bg-page hover:text-ink-primary"
              }`}
            >
              {f.label}
            </Link>
          );
        })}
      </div>

      <div className="mb-5">
        <SearchInput
          initialValue={q}
          placeholder="Search email, name, user id, or message…"
          extraParams={{
            status: status === "new" ? undefined : status,
            type: type !== "all" ? type : undefined,
            sort: sortDir === "asc" ? "asc" : undefined,
          }}
        />
      </div>

      <Card className="overflow-x-auto">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow className="hover:bg-transparent">
              <TableHead>
                <Link
                  href={feedbackHref({
                    status,
                    type,
                    q,
                    sort: nextSort,
                  })}
                  className="inline-flex items-center gap-1 hover:text-ink-primary"
                  aria-sort={sortDir === "asc" ? "ascending" : "descending"}
                >
                  Sent
                  <span className="text-ink-muted">
                    {sortDir === "desc" ? "↓" : "↑"}
                  </span>
                </Link>
              </TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>User ID</TableHead>
              <TableHead>Message</TableHead>
              <TableHead>App</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="whitespace-nowrap text-ink-muted">
                  {row.createdAt
                    ? new Date(row.createdAt).toLocaleString()
                    : "—"}
                </TableCell>
                <TableCell>{SUPPORT_TYPE_LABELS[row.type]}</TableCell>
                <TableCell className="font-medium">
                  {row.displayName ?? "—"}
                </TableCell>
                <TableCell className="text-ink-secondary">
                  {row.email ?? "—"}
                </TableCell>
                <TableCell>
                  {row.userId ? (
                    <Link
                      href={`/users/${row.userId}`}
                      title={row.userId}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {row.userId.slice(0, 8)}…
                    </Link>
                  ) : (
                    <span className="text-ink-muted" title="Account deleted or missing">
                      —
                    </span>
                  )}
                </TableCell>
                <TableCell className="max-w-md">
                  <p className="whitespace-pre-wrap break-words text-ink-primary">
                    {row.message}
                  </p>
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs text-ink-muted">
                  {[row.platform, row.appVersion, row.build]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </TableCell>
                <TableCell>
                  <StatusBadge
                    tone={supportMessageTone(row.status)}
                    label={SUPPORT_STATUS_LABELS[row.status]}
                  />
                </TableCell>
                <TableCell>
                  <StatusActions id={row.id} status={row.status} />
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={9}
                  className="py-10 text-center text-ink-muted"
                >
                  No feedback messages in this view.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
