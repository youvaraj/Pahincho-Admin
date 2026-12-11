"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setReportedAccountStatusAction } from "./actions";

const CONFIRM: Record<string, string> = {
  suspended:
    "Suspend this account? The person will be signed out and will see a restricted-account message until the account is restored.",
  banned:
    "Ban this account? The person will be signed out and will see a restricted-account message until the account is restored.",
  active: "Restore this account? The person will be able to sign in again.",
};

function StatusButton({
  reportId,
  status,
  label,
  tone,
}: {
  reportId: string;
  status: "active" | "suspended" | "banned";
  label: string;
  tone?: "critical";
}) {
  return (
    <form
      action={setReportedAccountStatusAction}
      onSubmit={(event) => {
        if (!window.confirm(CONFIRM[status])) event.preventDefault();
      }}
    >
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="status" value={status} />
      <button
        type="submit"
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "h-7 px-2 text-xs",
          tone === "critical" ? "border-critical/30 text-critical" : "",
        )}
      >
        {label}
      </button>
    </form>
  );
}

export function SafetyAccountActions({
  reportId,
  accountStatus,
  email,
}: {
  reportId: string;
  accountStatus: string;
  email: string | null;
}) {
  const restricted = accountStatus === "suspended" || accountStatus === "banned";

  return (
    <div className="flex flex-wrap gap-1">
      {!restricted ? (
        <>
          <StatusButton reportId={reportId} status="suspended" label="Suspend account" />
          <StatusButton reportId={reportId} status="banned" label="Ban account" tone="critical" />
        </>
      ) : (
        <>
          {accountStatus === "suspended" ? (
            <StatusButton reportId={reportId} status="banned" label="Ban account" tone="critical" />
          ) : null}
          <StatusButton reportId={reportId} status="active" label="Restore account" />
        </>
      )}
      {email ? (
        <a
          href={`mailto:${email}?subject=${encodeURIComponent("Your Pahincho account")}`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-7 px-2 text-xs")}
        >
          Email
        </a>
      ) : null}
    </div>
  );
}
