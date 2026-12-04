"use client";

import { useEffect, useState } from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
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
    <div className="flex h-screen overflow-hidden bg-page">
      <aside
        className={`flex h-full shrink-0 flex-col border-r border-border bg-surface py-3 transition-[width] duration-200 ${
          collapsed ? "w-14" : "w-52"
        }`}
      >
        <div
          className={`mb-3 flex items-center ${
            collapsed ? "justify-center px-1" : "justify-between gap-2 px-3"
          }`}
        >
          {!collapsed && (
            <span className="truncate text-sm font-semibold text-ink-primary">
              Pahincho Admin
            </span>
          )}
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
            className="rounded-md p-1 text-ink-muted transition-colors hover:bg-page hover:text-ink-primary"
          >
            {collapsed ? (
              <ChevronsRight size={16} strokeWidth={2} />
            ) : (
              <ChevronsLeft size={16} strokeWidth={2} />
            )}
          </button>
        </div>
        <Sidebar collapsed={collapsed} />
        <div
          className={`mt-auto flex flex-col gap-2 border-t border-border pt-3 ${
            collapsed ? "items-center px-1" : "px-3"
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
      <main className="min-w-0 flex-1 overflow-auto px-4 py-5">{children}</main>
    </div>
  );
}
