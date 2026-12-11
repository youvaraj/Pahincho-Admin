"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { isReportStatus, updateUserReportStatus } from "@/lib/chatSafety";

export async function setUserReportStatusAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const statusRaw = formData.get("status");
  if (!id || !isReportStatus(statusRaw)) return;
  await updateUserReportStatus(id, statusRaw);
  revalidatePath("/safety");
  revalidatePath("/users");
}
