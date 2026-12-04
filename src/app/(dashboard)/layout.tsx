import { requireAdmin } from "@/lib/auth";
import { DashboardShell } from "./DashboardShell";
import { DashboardFrame } from "./DashboardFrame";

// Every page under this layout reads the session cookie and queries Firestore
// per-request — never attempt to statically prerender them at build time.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();

  return (
    <DashboardShell>
      <DashboardFrame email={session.email}>{children}</DashboardFrame>
    </DashboardShell>
  );
}
