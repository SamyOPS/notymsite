"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { isInUseError, readForm, type AdminFormState } from "@/lib/admin/forms";
import { billingErrorMessage } from "@/lib/billing/errors";
import { customerSchema } from "@/lib/billing/schemas";
import { firstErrors } from "@/lib/validation/fields";

export type CustomerOption = {
  id: string;
  name: string;
  kind: string;
  city: string;
  email: string;
  phone: string;
};

/** Crée (id null) ou modifie une fiche client. */
export async function saveCustomer(
  id: string | null,
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const values = readForm(formData);
  const parsed = customerSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
      values,
    };
  }
  const query = id
    ? supabase.from("billing_customers").update(parsed.data).eq("id", id).select("id").single()
    : supabase.from("billing_customers").insert(parsed.data).select("id").single();
  const { data, error } = await query;
  if (error || !data) {
    return { status: "error", message: billingErrorMessage(error ?? {}), values };
  }
  redirect(`/facturation/clients/${data.id}?ok=${id ? "enregistre" : "cree"}`);
}

/** Création rapide pendant la saisie d'une facture (le brouillon reste ouvert). */
export async function quickCreateCustomer(
  input: Record<string, string>,
): Promise<
  | { ok: true; customer: CustomerOption }
  | { ok: false; message: string; errors?: Partial<Record<string, string>> }
> {
  const { supabase } = await requireAdmin();
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
    };
  }
  const { data, error } = await supabase
    .from("billing_customers")
    .insert(parsed.data)
    .select("id, name, kind, city, email, phone")
    .single();
  if (error || !data) return { ok: false, message: billingErrorMessage(error ?? {}) };
  return { ok: true, customer: data };
}

/** Supprime un client sans document ; sinon l'archive (masqué des listes). */
export async function deleteCustomer(id: string): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("billing_customers").delete().eq("id", id);
  if (error && isInUseError(error)) {
    const { error: archiveError } = await supabase
      .from("billing_customers")
      .update({ archived: true })
      .eq("id", id);
    if (archiveError) return { status: "error", message: billingErrorMessage(archiveError) };
    redirect("/facturation/clients?ok=archive");
  }
  if (error) return { status: "error", message: billingErrorMessage(error) };
  redirect("/facturation/clients?ok=supprime");
}
