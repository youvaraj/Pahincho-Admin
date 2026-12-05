"use client";

import { useEffect, useState } from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sidebar } from "./Sidebar";
import { SignOutButton } from "./SignOutButton";

const STORAGE_KEY = "pahincho-admin.navCollapsed";

export function DashboardFrame({
  email,
  children,
}: {
  email: string;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      // ignore quota / private mode
    }
  }, []);

  function toggle() {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside
        className={`flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar py-4 shadow-sm transition-[width] duration-200 ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        <div
          className={`mb-4 flex items-center ${
            collapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
          }`}
        >
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground">
                P
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-primary">Pahincho</p>
                <p className="truncate text-xs text-ink-muted">Admin</p>
              </div>
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
          >
            {collapsed ? <ChevronsRight /> : <ChevronsLeft />}
          </Button>
        </div>
        <Sidebar collapsed={collapsed} />
        <Separator className="mt-auto" />
        <div
          className={`flex flex-col gap-2 pt-3 ${
            collapsed ? "items-center px-2" : "px-4"
          }`}
        >
          {!collapsed && (
            <span className="truncate text-xs text-ink-muted" title={email}>
              {email}
            </span>
          )}
          <SignOutButton compact={collapsed} />
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-auto px-8 py-8">{children}</main>
    </div>
  );
}
