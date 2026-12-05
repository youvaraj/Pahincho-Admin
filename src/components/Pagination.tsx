import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function listHref(
  basePath: string,
  extraQuery: Record<string, string | undefined> | undefined,
  cursors: string[] = [],
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(extraQuery ?? {})) {
    if (value) params.set(key, value);
  }
  if (cursors.length > 0) params.set("cursors", cursors.join(","));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function Pagination({
  basePath,
  currentPage,
  hasPrev,
  hasNext,
  prevCursors = [],
  nextCursors = [],
  extraQuery,
  usePageParam = false,
}: {
  basePath: string;
  currentPage: number;
  hasPrev: boolean;
  hasNext: boolean;
  prevCursors?: string[];
  nextCursors?: string[];
  extraQuery?: Record<string, string | undefined>;
  usePageParam?: boolean;
}) {
  const prevHref = usePageParam
    ? listHref(basePath, {
        ...extraQuery,
        page: currentPage > 2 ? String(currentPage - 1) : undefined,
      })
    : listHref(basePath, extraQuery, prevCursors);
  const nextHref = usePageParam
    ? listHref(basePath, {
        ...extraQuery,
        page: String(currentPage + 1),
      })
    : listHref(basePath, extraQuery, nextCursors);

  const btn = buttonVariants({ variant: "outline", size: "default" });

  return (
    <div className="mt-6 flex items-center justify-between">
      {hasPrev ? (
        <Link href={prevHref} className={cn(btn, "no-underline")}>
          <ChevronLeft size={15} /> Previous
        </Link>
      ) : (
        <span className={cn(btn, "pointer-events-none opacity-40")}>
          <ChevronLeft size={15} /> Previous
        </span>
      )}

      <span className="text-sm text-ink-muted">Page {currentPage}</span>

      {hasNext ? (
        <Link href={nextHref} className={cn(btn, "no-underline")}>
          Next <ChevronRight size={15} />
        </Link>
      ) : (
        <span className={cn(btn, "pointer-events-none opacity-40")}>
          Next <ChevronRight size={15} />
        </span>
      )}
    </div>
  );
}
