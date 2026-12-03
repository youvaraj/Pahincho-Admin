import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "./firebaseAdmin";
import { getSupabaseAdmin, useSupabaseData } from "./supabaseAdmin";

export type AdjustPointsResult = {
  previousBalance: number;
  newBalance: number;
  amount: number;
};

/**
 * Atomically adjusts a user's points and appends a ledger row.
 * Supabase: `admin_adjust_points` RPC (profile + points_ledger).
 * Firebase escape hatch: Firestore transaction + points_transactions.
 */
export async function adjustUserPoints(params: {
  userId: string;
  amount: number;
  adminEmail: string;
}): Promise<AdjustPointsResult> {
  const { userId, amount, adminEmail } = params;
  if (!Number.isFinite(amount) || amount === 0) {
    throw new Error("Enter a non-zero points amount.");
  }
  if (!Number.isInteger(amount)) {
    throw new Error("Points amount must be a whole number.");
  }

  if (useSupabaseData()) {
    return adjustUserPointsSupabase({ userId, amount, adminEmail });
  }
  return adjustUserPointsFirebase({ userId, amount, adminEmail });
}

async function resolveProfileId(userId: string): Promise<string> {
  const sb = getSupabaseAdmin();
  const { data: byPk } = await sb
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();
  if (byPk?.id) return String(byPk.id);

  const { data: byLegacy, error } = await sb
    .from("profiles")
    .select("id")
    .eq("legacy_firebase_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!byLegacy?.id) throw new Error("User not found.");
  return String(byLegacy.id);
}

async function adjustUserPointsSupabase(params: {
  userId: string;
  amount: number;
  adminEmail: string;
}): Promise<AdjustPointsResult> {
  const profileId = await resolveProfileId(params.userId);
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.rpc("admin_adjust_points", {
    p_user_id: profileId,
    p_amount: params.amount,
    p_admin_email: params.adminEmail,
  });
  if (error) throw new Error(error.message);

  const row =
    data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const previousBalance = Number(row.previousBalance);
  const newBalance = Number(row.newBalance);
  const amount = Number(row.amount);
  if (
    !Number.isFinite(previousBalance) ||
    !Number.isFinite(newBalance) ||
    !Number.isFinite(amount)
  ) {
    throw new Error("Unexpected response from points adjust.");
  }
  return { previousBalance, newBalance, amount };
}

async function adjustUserPointsFirebase(params: {
  userId: string;
  amount: number;
  adminEmail: string;
}): Promise<AdjustPointsResult> {
  const { userId, amount, adminEmail } = params;
  const db = getAdminDb();
  const userRef = db.collection("users").doc(userId);

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists) throw new Error("User not found.");

    const data = snap.data() ?? {};
    const previousBalance = typeof data.points === "number" ? data.points : 0;
    const newBalance = previousBalance + amount;
    if (newBalance < 0) {
      throw new Error(
        `Cannot go below 0 points (current balance is ${previousBalance}).`,
      );
    }

    const update: Record<string, unknown> = {
      points: newBalance,
      updatedAt: FieldValue.serverTimestamp(),
      lastActivityAt: FieldValue.serverTimestamp(),
    };
    if (amount > 0) {
      const earned =
        typeof data.totalPointsEarned === "number" ? data.totalPointsEarned : 0;
      update.totalPointsEarned = earned + amount;
    }

    tx.update(userRef, update);
    return { previousBalance, newBalance, amount };
  });

  await db.collection("points_transactions").add({
    userId,
    type: amount >= 0 ? "bonus" : "penalty",
    category: "by admin",
    amount,
    balance: result.newBalance,
    description: "Override or update pinchos by Support admin",
    relatedItemId: null,
    relatedItemTitle: null,
    otherPartyUserId: null,
    otherPartyName: null,
    metadata: {
      source: "pahincho-admin",
      adjustedBy: adminEmail,
      previousBalance: result.previousBalance,
    },
    createdAt: FieldValue.serverTimestamp(),
  });

  return result;
}
