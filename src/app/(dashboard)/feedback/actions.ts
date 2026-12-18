"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import {
  isSupportMessageStatus,
  updateSupportMessageStatus,
} from "@/lib/supportMessages";
import { updateWebsiteFeedbackStatus } from "@/lib/websiteFeedback";

export async function setSupportMessageStatusAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const statusRaw = formData.get("status");
  if (!id || !isSupportMessageStatus(statusRaw)) return;

  if (formData.get("source") === "website") {
    await updateWebsiteFeedbackStatus(id, statusRaw);
  } else {
    await updateSupportMessageStatus(id, statusRaw);
  }
  revalidatePath("/feedback");
}
