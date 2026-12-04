"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { BASE_PATH } from "@/lib/basePath";

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();

  async function handleSignOut() {
    await fetch(`${BASE_PATH}/api/auth/logout`, { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleSignOut}
        title="Sign out"
        aria-label="Sign out"
        className="rounded-md p-1.5 text-ink-secondary hover:bg-page hover:text-ink-primary"
      >
        <LogOut size={16} strokeWidth={2} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      className="text-sm text-ink-secondary underline-offset-2 hover:text-ink-primary hover:underline"
    >
      Sign out
    </button>
  );
}
