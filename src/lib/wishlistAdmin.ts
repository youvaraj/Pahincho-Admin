import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "./firebaseAdmin";
import { getSupabaseAdmin, useSupabaseData } from "./supabaseAdmin";

/** Hard-delete wishlist docs and decrement each poster's wishlistCount. */
export async function deleteWishlistItems(
  wishlistIds: string[],
): Promise<number> {
  const unique = [
    ...new Set(wishlistIds.map((id) => id.trim()).filter(Boolean)),
  ];
  if (unique.length === 0) return 0;

  if (useSupabaseData()) {
    return deleteWishlistItemsSupabase(unique);
  }
  return deleteWishlistItemsFirebase(unique);
}

async function deleteWishlistItemsSupabase(ids: string[]): Promise<number> {
  const sb = getSupabaseAdmin();

  const { data: rows, error: selectError } = await sb
    .from("wishlist")
    .select("id, user_id")
    .in("id", ids);
  if (selectError) throw new Error(selectError.message);
  if (!rows || rows.length === 0) return 0;

  const userDecrements = new Map<string, number>();
  for (const row of rows) {
    const userId = typeof row.user_id === "string" ? row.user_id : "";
    if (!userId) continue;
    userDecrements.set(userId, (userDecrements.get(userId) ?? 0) + 1);
  }

  const deleteIds = rows.map((r) => String(r.id));
  const { error: deleteError } = await sb
    .from("wishlist")
    .delete()
    .in("id", deleteIds);
  if (deleteError) throw new Error(deleteError.message);

  for (const [userId, count] of userDecrements) {
    const { data: profile, error: profileError } = await sb
      .from("profiles")
      .select("source")
      .eq("id", userId)
      .maybeSingle();
    if (profileError) throw new Error(profileError.message);
    if (!profile) continue;

    const source =
      profile.source &&
      typeof profile.source === "object" &&
      !Array.isArray(profile.source)
        ? (profile.source as Record<string, unknown>)
        : {};
    const current =
      typeof source.wishlistCount === "number" ? source.wishlistCount : 0;
    const { error: updateError } = await sb
      .from("profiles")
      .update({
        source: {
          ...source,
          wishlistCount: Math.max(0, current - count),
        },
      })
      .eq("id", userId);
    if (updateError) throw new Error(updateError.message);
  }

  return deleteIds.length;
}

async function deleteWishlistItemsFirebase(ids: string[]): Promise<number> {
  const db = getAdminDb();
  const refs = ids.map((id) => db.collection("wishlist").doc(id));
  const snaps = await db.getAll(...refs);

  const userDecrements = new Map<string, number>();
  const batch = db.batch();
  let deleted = 0;

  for (const snap of snaps) {
    if (!snap.exists) continue;
    const userId = snap.data()?.userId;
    if (typeof userId === "string" && userId) {
      userDecrements.set(userId, (userDecrements.get(userId) ?? 0) + 1);
    }
    batch.delete(snap.ref);
    deleted += 1;
  }

  if (deleted === 0) return 0;

  const userIds = [...userDecrements.keys()];
  const existingUserIds = new Set<string>();
  if (userIds.length > 0) {
    const userSnaps = await db.getAll(
      ...userIds.map((id) => db.collection("users").doc(id)),
    );
    for (const userSnap of userSnaps) {
      if (userSnap.exists) existingUserIds.add(userSnap.id);
    }
  }

  for (const [userId, count] of userDecrements) {
    if (!existingUserIds.has(userId)) continue;
    batch.update(db.collection("users").doc(userId), {
      wishlistCount: FieldValue.increment(-count),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();
  return deleted;
}
