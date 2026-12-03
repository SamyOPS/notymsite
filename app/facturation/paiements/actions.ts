"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { readForm, type AdminFormState } from "@/lib/admin/forms";
import { billingErrorMessage } from "@/lib/billing/errors";
import { paymentSchema } from "@/lib/billing/schemas";
import { firstErrors } from "@/lib/validation/fields";

/**
 * Paiement (ou remboursement) sur une facture émise. L'identifiant est
 * généré à l'affichage du formulaire : un double envoi est ignoré par la
 * base (« on conflict do nothing ») au lieu d'enregistrer deux paiements.
 * La base vérifie aussi que le montant ne dépasse pas le reste à payer.
 */
export async function recordPayment(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const values = readForm(formData);
  const parsed = paymentSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
      values,
    };
  }
  const { error } = await supabase
    .from("billing_payments")
    .upsert(parsed.data, { onConflict: "id", ignoreDuplicates: true });
  if (error) {
    const message = billingErrorMessage(error);
    return { status: "error", message, errors: { amount_cents: message }, values };
  }
  redirect(
    `/facturation/documents/${parsed.data.invoice_id}?ok=${parsed.data.kind === "refund" ? "remboursement" : "paiement"}`,
  );
}

export async function deletePayment(
  paymentId: string,
  invoiceId: string,
): Promise<{ ok: false; message: string } | { ok: true }> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("billing_payments").delete().eq("id", paymentId);
  if (error) return { ok: false, message: billingErrorMessage(error) };
  redirect(`/facturation/documents/${invoiceId}?ok=supprime`);
}
