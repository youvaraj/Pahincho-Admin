import { Card } from "./Card";

function formatCompact(value: number): string {
  if (value < 1000) return value.toLocaleString();
  return Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

export function StatTile({
  label,
  value,
  sub,
  compact = true,
}: {
  label: string;
  value: number;
  sub?: string;
  compact?: boolean;
}) {
  const display = compact ? formatCompact(value) : value.toLocaleString();
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-ink-secondary">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-ink-primary">{display}</p>
      {sub && <p className="mt-1.5 text-xs text-ink-muted">{sub}</p>}
    </Card>
  );
}
