"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import {
  isAccountStatus,
  isReportStatus,
  setReportedAccountStatus,
  updateUserReportStatus,
} from "@/lib/chatSafety";

export async function setUserReportStatusAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const statusRaw = formData.get("status");
  if (!id || !isReportStatus(statusRaw)) return;
  await updateUserReportStatus(id, statusRaw);
  revalidatePath("/safety");
  revalidatePath("/users");
}

export async function setReportedAccountStatusAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const reportId = String(formData.get("reportId") ?? "").trim();
  const status = formData.get("status");
  if (!reportId || !isAccountStatus(status)) return;
  await setReportedAccountStatus(reportId, status, admin.email);
  revalidatePath("/safety");
  revalidatePath("/users");
}
