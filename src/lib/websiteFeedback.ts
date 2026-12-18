import "server-only";

import type { Timestamp } from "firebase-admin/firestore";
import { getWebDb } from "./firebaseAdmin";
import {
  isSupportMessageStatus,
  type SupportMessageStatus,
} from "./supportMessages";

// Feedback drawer on pahincho.com writes to Firestore `feedback` in the
// pahincho-web project. Entries without a `status` are treated as new.

export type WebsiteFeedbackRow = {
  id: string;
  createdAt: string | null;
  displayName: string | null;
  email: string | null;
  message: string;
  status: SupportMessageStatus;
};

// Volume is small; filter status and search in memory (Firestore has no
// substring search, and older entries have no status field to query on).
const SCAN_LIMIT = 500;
const PAGE_LIMIT = 100;

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function mapDoc(id: string, data: Record<string, unknown>): WebsiteFeedbackRow {
  const submittedAt = data.submittedAt as Timestamp | undefined;
  const name = [str(data.firstName), str(data.lastName)].filter(Boolean).join(" ");
  return {
    id,
    createdAt:
      submittedAt && typeof submittedAt.toDate === "function"
        ? submittedAt.toDate().toISOString()
        : null,
    displayName: name || null,
    email: str(data.email),
    message: typeof data.feedback === "string" ? data.feedback : "",
    status: isSupportMessageStatus(data.status) ? data.status : "new",
  };
}

export async function listWebsiteFeedback(filter: {
  status?: SupportMessageStatus | "all";
  q?: string;
  ascending?: boolean;
}): Promise<{ rows: WebsiteFeedbackRow[]; total: number }> {
  const snap = await getWebDb()
    .collection("feedback")
    .orderBy("submittedAt", filter.ascending ? "asc" : "desc")
    .limit(SCAN_LIMIT)
    .get();

  const term = filter.q?.trim().toLowerCase() ?? "";
  const matches = snap.docs
    .map((doc) => mapDoc(doc.id, doc.data()))
    .filter((row) => !filter.status || filter.status === "all" || row.status === filter.status)
    .filter(
      (row) =>
        !term ||
        [row.displayName, row.email, row.message].some((v) =>
          v?.toLowerCase().includes(term),
        ),
    );

  return { rows: matches.slice(0, PAGE_LIMIT), total: matches.length };
}

export async function updateWebsiteFeedbackStatus(
  id: string,
  status: SupportMessageStatus,
): Promise<void> {
  await getWebDb().collection("feedback").doc(id).update({ status });
}
