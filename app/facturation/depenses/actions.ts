"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { readForm, type AdminFormState } from "@/lib/admin/forms";
import { billingErrorMessage } from "@/lib/billing/errors";
import { expenseSchema } from "@/lib/billing/schemas";
import { RECEIPTS_BUCKET } from "@/lib/supabase/env";
import { firstErrors } from "@/lib/validation/fields";

/**
 * Dépense d'exploitation (création ou modification : l'identifiant vient
 * du formulaire). Le justificatif est déjà envoyé dans le bucket privé par
 * le navigateur ; seul son chemin, contrôlé ici, est enregistré.
 */
export async function saveExpense(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const values = readForm(formData);
  const parsed = expenseSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
      values,
    };
  }
  const { data: previous } = await supabase
    .from("billing_expenses")
    .select("receipt_path")
    .eq("id", parsed.data.id)
    .maybeSingle();
  const { error } = await supabase.from("billing_expenses").upsert(parsed.data, { onConflict: "id" });
  if (error) return { status: "error", message: billingErrorMessage(error), values };
  if (previous?.receipt_path && previous.receipt_path !== parsed.data.receipt_path) {
    await supabase.storage.from(RECEIPTS_BUCKET).remove([previous.receipt_path]);
  }
  const month = parsed.data.spent_on.slice(0, 7);
  redirect(`/facturation/depenses?mois=${month}&ok=${previous ? "enregistre" : "cree"}`);
}

export async function deleteExpense(id: string): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("billing_expenses")
    .delete()
    .eq("id", id)
    .select("receipt_path, spent_on");
  if (error) return { status: "error", message: billingErrorMessage(error) };
  const removed = data[0];
  if (removed?.receipt_path) await supabase.storage.from(RECEIPTS_BUCKET).remove([removed.receipt_path]);
  redirect(`/facturation/depenses${removed ? `?mois=${removed.spent_on.slice(0, 7)}&` : "?"}ok=supprime`);
}
