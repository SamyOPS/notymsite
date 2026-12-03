"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { isInUseError, readForm, type AdminFormState } from "@/lib/admin/forms";
import { billingErrorMessage } from "@/lib/billing/errors";
import { productSchema, stockMovementSchema } from "@/lib/billing/schemas";
import { firstErrors } from "@/lib/validation/fields";

export type ProductOption = {
  id: string;
  name: string;
  reference: string;
  unit: string;
  sale_price_cents: number;
  vat_rate_bp: number;
  purchase_price_cents: number | null;
  stock_tracked: boolean;
  stock_milli: number | null;
};

const UNIQUE_REFERENCE = "Cette référence est déjà utilisée par un autre produit.";

function productError(error: { code?: string; message?: string }) {
  if (error.code === "23505") return { message: UNIQUE_REFERENCE, field: "reference" };
  return { message: billingErrorMessage(error), field: undefined };
}

/** Crée (id null) ou modifie un produit. */
export async function saveProduct(
  id: string | null,
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const values = readForm(formData);
  const parsed = productSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
      values,
    };
  }
  const query = id
    ? supabase.from("billing_products").update(parsed.data).eq("id", id).select("id").single()
    : supabase.from("billing_products").insert(parsed.data).select("id").single();
  const { data, error } = await query;
  if (error || !data) {
    const { message, field } = productError(error ?? {});
    return { status: "error", message, errors: field ? { [field]: message } : undefined, values };
  }
  redirect(`/facturation/produits/${data.id}?ok=${id ? "enregistre" : "cree"}`);
}

/** Création rapide pendant la saisie d'une facture (le brouillon reste ouvert). */
export async function quickCreateProduct(
  input: Record<string, string>,
): Promise<
  | { ok: true; product: ProductOption }
  | { ok: false; message: string; errors?: Partial<Record<string, string>> }
> {
  const { supabase } = await requireAdmin();
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Certains champs sont à corriger.", errors: firstErrors(parsed.error) };
  }
  const { data, error } = await supabase
    .from("billing_products")
    .insert(parsed.data)
    .select("id, name, reference, unit, sale_price_cents, vat_rate_bp, purchase_price_cents, stock_tracked")
    .single();
  if (error || !data) {
    const { message, field } = productError(error ?? {});
    return { ok: false, message, errors: field ? { [field]: message } : undefined };
  }
  return { ok: true, product: { ...data, stock_milli: data.stock_tracked ? 0 : null } };
}

/** Entrée de stock (réception d'achat) ou correction d'inventaire. */
export async function addStockMovement(
  productId: string,
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const values = readForm(formData);
  const parsed = stockMovementSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Certains champs sont à corriger.",
      errors: firstErrors(parsed.error),
      values,
    };
  }
  const { data: product } = await supabase
    .from("billing_products")
    .select("stock_tracked")
    .eq("id", productId)
    .maybeSingle();
  if (!product?.stock_tracked) {
    return { status: "error", message: "Activez d'abord le suivi du stock pour ce produit.", values };
  }
  const { error } = await supabase
    .from("billing_stock_movements")
    .insert({ ...parsed.data, product_id: productId });
  if (error) return { status: "error", message: billingErrorMessage(error), values };
  redirect(`/facturation/produits/${productId}?ok=stock#stock`);
}

/** Supprime un produit jamais vendu ; sinon l'archive (masqué de la saisie). */
export async function deleteProduct(id: string): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const { data: moves } = await supabase
    .from("billing_stock_movements")
    .select("id")
    .eq("product_id", id)
    .limit(1);
  const { error } = moves?.length
    ? { error: { code: "23001" } }
    : await supabase.from("billing_products").delete().eq("id", id);
  if (error && isInUseError(error)) {
    const { error: archiveError } = await supabase
      .from("billing_products")
      .update({ archived: true })
      .eq("id", id);
    if (archiveError) return { status: "error", message: billingErrorMessage(archiveError) };
    redirect("/facturation/produits?ok=archive");
  }
  if (error) return { status: "error", message: billingErrorMessage(error) };
  redirect("/facturation/produits?ok=supprime");
}

export async function restoreProduct(id: string): Promise<AdminFormState> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("billing_products").update({ archived: false }).eq("id", id);
  if (error) return { status: "error", message: billingErrorMessage(error) };
  redirect(`/facturation/produits/${id}?ok=enregistre`);
}
