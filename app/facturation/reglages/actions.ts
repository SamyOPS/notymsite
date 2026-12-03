"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { readForm, type AdminFormState } from "@/lib/admin/forms";
import { billingErrorMessage } from "@/lib/billing/errors";
import { settingsSchema } from "@/lib/billing/schemas";
import { firstErrors } from "@/lib/validation/fields";

/** Informations de l'entreprise. Les documents déjà émis gardent leur copie. */
export async function saveSettings(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const values = readForm(formData);
  const parsed = settingsSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
      values,
    };
  }
  const { error } = await supabase.from("billing_settings").update(parsed.data).eq("id", 1);
  if (error) return { status: "error", message: billingErrorMessage(error), values };
  redirect("/facturation/reglages?ok=enregistre");
}
