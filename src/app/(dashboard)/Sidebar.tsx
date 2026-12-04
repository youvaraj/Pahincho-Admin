"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Flag,
  Heart,
  LayoutDashboard,
  Package,
  UserRound,
  Users,
} from "lucide-react";

const NAV_LINKS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/users", label: "Users", icon: Users },
  { href: "/guests", label: "Guest users", icon: UserRound },
  { href: "/items", label: "Items", icon: Package },
  { href: "/wishlist", label: "Wishlist", icon: Heart },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/claims", label: "Claims", icon: Flag },
];

export function Sidebar({ collapsed = false }: { collapsed?: boolean }) {
  const pathname = usePathname();

  return (
    <nav className={`flex flex-1 flex-col gap-1 ${collapsed ? "px-1.5" : "px-2"}`}>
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
            className={`flex items-center rounded-lg py-2 text-sm font-medium transition-colors ${
              collapsed ? "justify-center px-0" : "gap-2.5 px-2.5"
            } ${
              isActive
                ? "bg-accent-soft text-accent"
                : "text-ink-secondary hover:bg-page hover:text-ink-primary"
            }`}
          >
            <Icon size={17} strokeWidth={2} className="shrink-0" />
            {!collapsed && <span className="truncate">{link.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
