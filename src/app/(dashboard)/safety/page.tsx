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
import { reportStatusTone, userTone } from "@/lib/statusTone";
import { SafetyAccountActions } from "./SafetyAccountActions";
import {
  BLOCK_EVENT_LABELS,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  REPORT_STATUS_LABELS,
  countBlockedUsers,
  countUserReports,
  isReportReason,
  isReportStatus,
  listBlockEvents,
  listBlockedUsers,
  listUserReports,
  type ReportReason,
  type ReportStatus,
} from "@/lib/chatSafety";
import { setUserReportStatusAction } from "./actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SafetyView = "reports" | "blocks" | "history";

function safetyHref(input: {
  view?: SafetyView;
  status?: ReportStatus | "all";
  reason?: ReportReason | "all";
  q?: string;
}): string {
  const params = new URLSearchParams();
  if (input.view && input.view !== "reports") params.set("view", input.view);
  if (input.status === "all") params.set("status", "all");
  else if (input.status && input.status !== "new") params.set("status", input.status);
  if (input.reason && input.reason !== "all") params.set("reason", input.reason);
  if (input.q?.trim()) params.set("q", input.q.trim());
  const qs = params.toString();
  return qs ? `/safety?${qs}` : "/safety";
}

function PersonLink({
  id,
  name,
  email,
}: {
  id: string | null;
  name: string | null;
  email: string | null;
}) {
  const label = name || email || (id ? `${id.slice(0, 8)}…` : "—");
  return (
    <div className="min-w-0">
      {id ? (
        <Link href={`/users/${id}`} className="font-medium text-accent hover:underline">
          {label}
        </Link>
      ) : (
        <span className="font-medium">{label}</span>
      )}
      {email ? <p className="text-xs text-ink-muted">{email}</p> : null}
    </div>
  );
}

function ReportActions({ id, status }: { id: string; status: ReportStatus }) {
  const next =
    status === "new"
      ? (["reviewed", "closed"] as const)
      : status === "reviewed"
        ? (["new", "closed"] as const)
        : (["new", "reviewed"] as const);

  return (
    <div className="flex flex-wrap gap-1">
      {next.map((value) => (
        <form key={value} action={setUserReportStatusAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value={value} />
          <button
            type="submit"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-7 px-2 text-xs")}
          >
            {value === "new" ? "Reopen" : value === "reviewed" ? "Mark reviewed" : "Close"}
          </button>
        </form>
      ))}
    </div>
  );
}

export default async function SafetyPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    status?: string;
    reason?: string;
    q?: string;
  }>;
}) {
  const { view: viewParam, status: statusParam, reason: reasonParam, q = "" } = await searchParams;
  const view: SafetyView =
    viewParam === "blocks" || viewParam === "history" ? viewParam : "reports";
  const status: ReportStatus | "all" =
    statusParam === "all" ? "all" : isReportStatus(statusParam) ? statusParam : "new";
  const reason: ReportReason | "all" = isReportReason(reasonParam) ? reasonParam : "all";

  const [reports, reportCount, blocks, blockCount, events] = await Promise.all([
    view === "reports" ? listUserReports({ status, reason, q }) : Promise.resolve([]),
    countUserReports({ status, reason }),
    view === "blocks" ? listBlockedUsers({ q }) : Promise.resolve([]),
    countBlockedUsers(),
    view === "history" ? listBlockEvents({ q }) : Promise.resolve([]),
  ]);

  const count = view === "reports" ? reportCount : view === "blocks" ? blockCount : events.length;

  return (
    <div className="w-full">
      <PageHeader
        title="Safety"
        count={count}
        description="Chat reports and blocks. Review reports here. Suspend or ban acts on the reported account. A personal block stays in place unless the person who blocked unblocks."
      />

      <div className="mb-4 flex flex-wrap gap-1">
        {(
          [
            { value: "reports", label: "Reports" },
            { value: "blocks", label: "Current blocks" },
            { value: "history", label: "Block history" },
          ] as const
        ).map((item) => {
          const active = item.value === view;
          return (
            <Link
              key={item.value}
              href={safetyHref({ view: item.value, status, reason, q })}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-accent-soft text-accent"
                  : "text-ink-secondary hover:bg-page hover:text-ink-primary"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>

      {view === "reports" ? (
        <>
          <div className="mb-4 flex flex-wrap gap-1">
            {(
              [
                { value: "new", label: "New" },
                { value: "reviewed", label: "Reviewed" },
                { value: "closed", label: "Closed" },
                { value: "all", label: "All" },
              ] as const
            ).map((item) => {
              const active = item.value === status;
              return (
                <Link
                  key={item.value}
                  href={safetyHref({ view, status: item.value, reason, q })}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "text-ink-secondary hover:bg-page hover:text-ink-primary"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
          <div className="mb-4 flex flex-wrap gap-1">
            <Link
              href={safetyHref({ view, status, reason: "all", q })}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                reason === "all"
                  ? "bg-accent-soft text-accent"
                  : "text-ink-secondary hover:bg-page hover:text-ink-primary"
              }`}
            >
              All reasons
            </Link>
            {REPORT_REASONS.map((value) => {
              const active = reason === value;
              return (
                <Link
                  key={value}
                  href={safetyHref({ view, status, reason: value, q })}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "text-ink-secondary hover:bg-page hover:text-ink-primary"
                  }`}
                >
                  {REPORT_REASON_LABELS[value]}
                </Link>
              );
            })}
          </div>
        </>
      ) : null}

      <div className="mb-5">
        <SearchInput
          initialValue={q}
          placeholder="Search name, email, or details…"
          extraParams={{
            view: view === "reports" ? undefined : view,
            status: view === "reports" && status !== "new" ? status : undefined,
            reason: view === "reports" && reason !== "all" ? reason : undefined,
          }}
        />
      </div>

      {view === "reports" ? (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow className="hover:bg-transparent">
                <TableHead>When</TableHead>
                <TableHead>Reporter</TableHead>
                <TableHead>Reported</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Details</TableHead>
                <TableHead>Against</TableHead>
                <TableHead>Block</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-ink-muted">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString() : "—"}
                  </TableCell>
                  <TableCell>
                    <PersonLink id={row.reporterId} name={row.reporterName} email={row.reporterEmail} />
                  </TableCell>
                  <TableCell>
                    <PersonLink id={row.reportedId} name={row.reportedName} email={row.reportedEmail} />
                  </TableCell>
                  <TableCell>{REPORT_REASON_LABELS[row.reason]}</TableCell>
                  <TableCell className="max-w-sm whitespace-pre-wrap break-words">
                    {row.details || "—"}
                  </TableCell>
                  <TableCell>{row.reportsAgainst}</TableCell>
                  <TableCell>{row.blockActive ? "Active" : "Not active"}</TableCell>
                  <TableCell>
                    <StatusBadge tone={reportStatusTone(row.status)} label={REPORT_STATUS_LABELS[row.status]} />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-2">
                      <StatusBadge
                        tone={userTone(row.reportedAccountStatus)}
                        label={row.reportedAccountStatus}
                      />
                      {row.reportedId ? (
                        <SafetyAccountActions
                          reportId={row.id}
                          accountStatus={row.reportedAccountStatus}
                          email={row.reportedEmail}
                        />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <ReportActions id={row.id} status={row.status} />
                  </TableCell>
                </TableRow>
              ))}
              {reports.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={10} className="py-10 text-center text-ink-muted">
                    No reports in this view.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>
      ) : null}

      {view === "blocks" ? (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow className="hover:bg-transparent">
                <TableHead>When</TableHead>
                <TableHead>Blocked by</TableHead>
                <TableHead>Blocked user</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {blocks.map((row) => (
                <TableRow key={`${row.blockerId}:${row.blockedId}`}>
                  <TableCell className="whitespace-nowrap text-ink-muted">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString() : "—"}
                  </TableCell>
                  <TableCell>
                    <PersonLink id={row.blockerId} name={row.blockerName} email={row.blockerEmail} />
                  </TableCell>
                  <TableCell>
                    <PersonLink id={row.blockedId} name={row.blockedName} email={row.blockedEmail} />
                  </TableCell>
                </TableRow>
              ))}
              {blocks.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={3} className="py-10 text-center text-ink-muted">
                    No current blocks.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>
      ) : null}

      {view === "history" ? (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow className="hover:bg-transparent">
                <TableHead>When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>By</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-ink-muted">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString() : "—"}
                  </TableCell>
                  <TableCell>{BLOCK_EVENT_LABELS[row.action]}</TableCell>
                  <TableCell>
                    <PersonLink id={row.blockerId} name={row.blockerName} email={row.blockerEmail} />
                  </TableCell>
                  <TableCell>
                    <PersonLink id={row.blockedId} name={row.blockedName} email={row.blockedEmail} />
                  </TableCell>
                  <TableCell>
                    {row.reason && isReportReason(row.reason)
                      ? REPORT_REASON_LABELS[row.reason]
                      : row.reason || "—"}
                  </TableCell>
                  <TableCell className="max-w-sm whitespace-pre-wrap break-words">
                    {row.details || "—"}
                  </TableCell>
                </TableRow>
              ))}
              {events.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6} className="py-10 text-center text-ink-muted">
                    No block history yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
