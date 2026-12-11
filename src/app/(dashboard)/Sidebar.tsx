"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Flag,
  Heart,
  LayoutDashboard,
  MessageSquareText,
  Package,
  Shield,
  UserRound,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/users", label: "Users", icon: Users },
  { href: "/guests", label: "Guest users", icon: UserRound },
  { href: "/items", label: "Items", icon: Package },
  { href: "/wishlist", label: "Wishlist", icon: Heart },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/claims", label: "Claims", icon: Flag },
  { href: "/feedback", label: "Customer Feedback", icon: MessageSquareText },
  { href: "/safety", label: "Safety", icon: Shield },
];

export function Sidebar({ collapsed = false }: { collapsed?: boolean }) {
  const pathname = usePathname();

  return (
    <nav className={`flex flex-1 flex-col gap-1 ${collapsed ? "px-2" : "px-3"}`}>
      {NAV_LINKS.map((link) => {
        const isActive = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
        const Icon = link.icon;
        return (
          <Link
            key={link.href}
            href={link.href}
            prefetch={false}
            title={collapsed ? link.label : undefined}
            aria-label={link.label}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex items-center rounded-lg py-2 text-sm font-medium transition-colors",
              collapsed ? "justify-center px-0" : "gap-3 px-3",
              isActive
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-ink-secondary hover:bg-muted hover:text-ink-primary",
            )}
          >
            <Icon size={18} strokeWidth={2} className="shrink-0" />
            {!collapsed && <span className="truncate">{link.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
