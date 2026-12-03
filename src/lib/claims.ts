import "server-only";

import {
  FieldValue,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { getAdminDb } from "./firebaseAdmin";
import {
  generateClaimNumber,
  isClaimStatus,
  type AdminClaimRow,
  type ClaimCommentRow,
  type ClaimInput,
  type ClaimStatus,
} from "./claimTypes";
import { getSupabaseAdmin, useSupabaseData } from "./supabaseAdmin";

export type {
  AdminClaimRow,
  ClaimCommentRow,
  ClaimInput,
  ClaimStatus,
} from "./claimTypes";
export {
  CLAIM_STATUSES,
  CLAIM_STATUS_LABELS,
  generateClaimNumber,
  isClaimStatus,
  normalizeClaimInput,
} from "./claimTypes";

function toIso(value: unknown): string | null {
  if (typeof value === "string" && value) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const ts = value as { toDate?: () => Date } | undefined;
  return ts && typeof ts.toDate === "function" ? ts.toDate().toISOString() : null;
}

function mapSupabaseClaim(row: Record<string, unknown>): AdminClaimRow {
  return {
    id: String(row.id),
    claimNumber:
      typeof row.claim_number === "string" && row.claim_number
        ? row.claim_number
        : String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    firstName: typeof row.first_name === "string" ? row.first_name : "",
    lastName: typeof row.last_name === "string" ? row.last_name : "",
    email: typeof row.email === "string" ? row.email : "",
    title: typeof row.title === "string" ? row.title : "",
    details: typeof row.details === "string" ? row.details : "",
    status: isClaimStatus(row.status) ? row.status : "new",
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    createdBy: typeof row.created_by === "string" ? row.created_by : null,
    updatedBy: typeof row.updated_by === "string" ? row.updated_by : null,
    confirmationEmailSentAt: toIso(row.confirmation_email_sent_at),
    confirmationEmailError:
      typeof row.confirmation_email_error === "string"
        ? row.confirmation_email_error
        : null,
  };
}

function toClaimRow(doc: QueryDocumentSnapshot<DocumentData>): AdminClaimRow {
  const d = doc.data();
  return {
    id: doc.id,
    claimNumber:
      typeof d.claimNumber === "string" && d.claimNumber
        ? d.claimNumber
        : doc.id,
    userId: typeof d.userId === "string" && d.userId ? d.userId : null,
    firstName: typeof d.firstName === "string" ? d.firstName : "",
    lastName: typeof d.lastName === "string" ? d.lastName : "",
    email: typeof d.email === "string" ? d.email : "",
    title: typeof d.title === "string" ? d.title : "",
    details: typeof d.details === "string" ? d.details : "",
    status: isClaimStatus(d.status) ? d.status : "new",
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
    createdBy: typeof d.createdBy === "string" ? d.createdBy : null,
    updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : null,
    confirmationEmailSentAt: toIso(d.confirmationEmailSentAt),
    confirmationEmailError:
      typeof d.confirmationEmailError === "string"
        ? d.confirmationEmailError
        : null,
  };
}

function toCommentRow(doc: QueryDocumentSnapshot<DocumentData>): ClaimCommentRow {
  const d = doc.data();
  return {
    id: doc.id,
    body: typeof d.body === "string" ? d.body : "",
    authorEmail: typeof d.authorEmail === "string" ? d.authorEmail : "",
    createdAt: toIso(d.createdAt),
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Resolve profile UUID from form/user link (uuid or legacy Firebase id). */
async function resolveProfileUserId(
  userId: string | null,
): Promise<string | null> {
  if (!userId) return null;
  const sb = getSupabaseAdmin();
  if (UUID_RE.test(userId)) {
    const { data: byPk, error } = await sb
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (byPk?.id) return String(byPk.id);
  }

  const { data: byLegacy, error } = await sb
    .from("profiles")
    .select("id")
    .eq("legacy_firebase_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return byLegacy?.id ? String(byLegacy.id) : null;
}

export async function listAdminClaims(
  status?: ClaimStatus | "all",
): Promise<AdminClaimRow[]> {
  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    let q = sb
      .from("admin_claims")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status && status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => mapSupabaseClaim(r as Record<string, unknown>));
  }

  const snap = await getAdminDb()
    .collection("claims")
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();
  const rows = snap.docs.map(toClaimRow);
  if (!status || status === "all") return rows;
  return rows.filter((row) => row.status === status);
}

/** Admin support claims for a specific user. */
export async function listAdminClaimsForUser(
  userId: string,
): Promise<AdminClaimRow[]> {
  if (useSupabaseData()) {
    const profileId = (await resolveProfileUserId(userId)) ?? userId;
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("admin_claims")
      .select("*")
      .eq("user_id", profileId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => mapSupabaseClaim(r as Record<string, unknown>));
  }

  const snap = await getAdminDb()
    .collection("claims")
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();
  return snap.docs.map(toClaimRow).filter((row) => row.userId === userId);
}

export async function getAdminClaimById(
  id: string,
): Promise<AdminClaimRow | null> {
  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("admin_claims")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapSupabaseClaim(data as Record<string, unknown>) : null;
  }

  const doc = await getAdminDb().collection("claims").doc(id).get();
  if (!doc.exists) return null;
  return toClaimRow(doc as QueryDocumentSnapshot<DocumentData>);
}

export type CreatedClaim = {
  id: string;
  claimNumber: string;
};

export async function createAdminClaim(
  input: ClaimInput,
  adminEmail: string,
): Promise<CreatedClaim> {
  if (useSupabaseData()) {
    const claimNumber = generateClaimNumber();
    const userId = await resolveProfileUserId(input.userId);
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("admin_claims")
      .insert({
        claim_number: claimNumber,
        user_id: userId,
        first_name: input.firstName,
        last_name: input.lastName,
        email: input.email,
        title: input.title,
        details: input.details,
        status: input.status,
        created_by: adminEmail,
        updated_by: adminEmail,
        confirmation_email_sent_at: null,
        confirmation_email_error: null,
      })
      .select("id, claim_number")
      .single();
    if (error) throw new Error(error.message);
    return { id: String(data.id), claimNumber: String(data.claim_number) };
  }

  const claimNumber = generateClaimNumber();
  const ref = await getAdminDb().collection("claims").add({
    ...input,
    userId: input.userId,
    claimNumber,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    createdBy: adminEmail,
    updatedBy: adminEmail,
    confirmationEmailSentAt: null,
    confirmationEmailError: null,
  });
  return { id: ref.id, claimNumber };
}

export async function recordClaimConfirmationEmailResult(
  id: string,
  result: { ok: true; providerId: string } | { ok: false; error: string },
): Promise<void> {
  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    if (result.ok) {
      const { error } = await sb
        .from("admin_claims")
        .update({
          confirmation_email_sent_at: new Date().toISOString(),
          confirmation_email_error: null,
          confirmation_email_provider_id: result.providerId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) throw new Error(error.message);
      return;
    }
    const { error } = await sb
      .from("admin_claims")
      .update({
        confirmation_email_sent_at: null,
        confirmation_email_error: result.error.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }

  const ref = getAdminDb().collection("claims").doc(id);
  if (result.ok) {
    await ref.update({
      confirmationEmailSentAt: FieldValue.serverTimestamp(),
      confirmationEmailError: null,
      confirmationEmailProviderId: result.providerId,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return;
  }

  await ref.update({
    confirmationEmailSentAt: null,
    confirmationEmailError: result.error.slice(0, 500),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

export async function updateAdminClaim(
  id: string,
  input: ClaimInput,
  adminEmail: string,
): Promise<void> {
  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    const { data: existing, error: getError } = await sb
      .from("admin_claims")
      .select("id, user_id")
      .eq("id", id)
      .maybeSingle();
    if (getError) throw new Error(getError.message);
    if (!existing) throw new Error("Claim not found.");

    const resolved = await resolveProfileUserId(input.userId);
    const userId =
      resolved ??
      (existing.user_id ? String(existing.user_id) : null);

    const { error } = await sb
      .from("admin_claims")
      .update({
        user_id: userId,
        first_name: input.firstName,
        last_name: input.lastName,
        email: input.email,
        title: input.title,
        details: input.details,
        status: input.status,
        updated_by: adminEmail,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }

  const ref = getAdminDb().collection("claims").doc(id);
  const doc = await ref.get();
  if (!doc.exists) throw new Error("Claim not found.");

  const existingUserId = doc.data()?.userId;
  const userId =
    input.userId ??
    (typeof existingUserId === "string" && existingUserId
      ? existingUserId
      : null);

  await ref.update({
    ...input,
    userId,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: adminEmail,
  });
}

export async function deleteAdminClaim(id: string): Promise<void> {
  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    const { data, error: getError } = await sb
      .from("admin_claims")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (getError) throw new Error(getError.message);
    if (!data) throw new Error("Claim not found.");

    // Comments cascade via FK.
    const { error } = await sb.from("admin_claims").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }

  const db = getAdminDb();
  const ref = db.collection("claims").doc(id);
  const doc = await ref.get();
  if (!doc.exists) throw new Error("Claim not found.");

  const commentsSnap = await ref.collection("comments").get();
  const batch = db.batch();
  for (const comment of commentsSnap.docs) batch.delete(comment.ref);
  batch.delete(ref);
  await batch.commit();
}

export async function listClaimComments(
  claimId: string,
): Promise<ClaimCommentRow[]> {
  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("admin_claim_comments")
      .select("*")
      .eq("claim_id", claimId)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({
      id: String(row.id),
      body: typeof row.body === "string" ? row.body : "",
      authorEmail:
        typeof row.author_email === "string" ? row.author_email : "",
      createdAt: toIso(row.created_at),
    }));
  }

  const snap = await getAdminDb()
    .collection("claims")
    .doc(claimId)
    .collection("comments")
    .orderBy("createdAt", "asc")
    .limit(200)
    .get();
  return snap.docs.map(toCommentRow);
}

export async function addClaimComment(
  claimId: string,
  body: string,
  adminEmail: string,
): Promise<void> {
  const trimmed = body.trim();
  if (!trimmed) throw new Error("Comment cannot be empty.");

  if (useSupabaseData()) {
    const sb = getSupabaseAdmin();
    const { data: claim, error: getError } = await sb
      .from("admin_claims")
      .select("id")
      .eq("id", claimId)
      .maybeSingle();
    if (getError) throw new Error(getError.message);
    if (!claim) throw new Error("Claim not found.");

    const { error: insertError } = await sb.from("admin_claim_comments").insert({
      claim_id: claimId,
      body: trimmed,
      author_email: adminEmail,
    });
    if (insertError) throw new Error(insertError.message);

    const { error: updateError } = await sb
      .from("admin_claims")
      .update({
        updated_by: adminEmail,
        updated_at: new Date().toISOString(),
      })
      .eq("id", claimId);
    if (updateError) throw new Error(updateError.message);
    return;
  }

  const claimRef = getAdminDb().collection("claims").doc(claimId);
  const claim = await claimRef.get();
  if (!claim.exists) throw new Error("Claim not found.");

  await claimRef.collection("comments").add({
    body: trimmed,
    authorEmail: adminEmail,
    createdAt: FieldValue.serverTimestamp(),
  });

  await claimRef.update({
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: adminEmail,
  });
}
