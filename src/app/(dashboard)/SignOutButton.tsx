"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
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
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={handleSignOut}
        title="Sign out"
        aria-label="Sign out"
      >
        <LogOut />
      </Button>
    );
  }

  return (
    <Button type="button" variant="ghost" size="sm" onClick={handleSignOut} className="justify-start px-0">
      <LogOut />
      Sign out
    </Button>
  );
}
