import { getGuestUsers } from "@/lib/queries";
import { Card } from "@/components/Card";
import { PageHeader } from "@/components/PageHeader";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const HEADERS = [
  "User id",
  "First opened",
  "Last opened",
  "Location",
  "Location updated",
  "Searches",
  "Categories / types",
];

/** type:giveaway → Giveaways; category:tools → tools */
function formatCategoryLabel(raw: string): string {
  if (raw.startsWith("type:")) {
    const intent = raw.slice("type:".length);
    if (intent === "giveaway") return "Giveaways";
    if (intent === "lend") return "Lending";
    return intent;
  }
  if (raw.startsWith("category:")) return raw.slice("category:".length);
  return raw;
}

function formatWhen(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

function formatPlace(city: string | null, state: string | null, country: string | null): string {
  const parts = [city, state, country].filter(Boolean);
  return parts.length ? parts.join(", ") : "—";
}

export default async function GuestsPage() {
  const guests = await getGuestUsers();
  const withLocation = guests.filter((guest) => guest.city || guest.state || guest.country).length;

  return (
    <div className="w-full">
      <PageHeader
        title="Guest users"
        count={guests.length}
        description={`Anonymous browse sessions. Location, searches, and category/type filters appear once a guest browses. ${withLocation.toLocaleString()} of ${guests.length.toLocaleString()} have a city.`}
      />
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-border text-ink-secondary">
            <tr>
              {HEADERS.map((header) => (
                <th key={header} className="px-4 py-2 font-medium">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {guests.map((guest) => (
              <tr key={guest.uid} className="border-b border-border last:border-0">
                <td className="px-4 py-2 font-mono text-xs text-ink-secondary">{guest.uid}</td>
                <td className="px-4 py-2 text-ink-muted">{formatWhen(guest.createdAt)}</td>
                <td className="px-4 py-2 text-ink-muted">{formatWhen(guest.lastSignInAt)}</td>
                <td className="px-4 py-2">
                  {formatPlace(guest.city, guest.state, guest.country)}
                </td>
                <td className="px-4 py-2 text-ink-muted">{formatWhen(guest.locationUpdatedAt)}</td>
                <td className="px-4 py-2">
                  {guest.recentSearches.length ? guest.recentSearches.join(", ") : "—"}
                </td>
                <td className="px-4 py-2">
                  {guest.recentCategories.length
                    ? guest.recentCategories.map(formatCategoryLabel).join(", ")
                    : "—"}
                </td>
              </tr>
            ))}
            {guests.length === 0 && (
              <tr>
                <td colSpan={HEADERS.length} className="px-4 py-6 text-center text-ink-muted">
                  No anonymous guests.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
