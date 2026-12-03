"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { remainingCreditLines } from "@/lib/billing/credit";
import { creditedQuantities } from "@/lib/billing/data";
import { todayParis } from "@/lib/billing/dates";
import { billingErrorMessage } from "@/lib/billing/errors";
import { parseEuros } from "@/lib/billing/money";
import {
  cancelInvoiceSchema,
  creditNoteSchema,
  draftSchema,
  type CreditNoteInput,
  type DraftInput,
} from "@/lib/billing/schemas";
import { firstErrors } from "@/lib/validation/fields";

export type ActionResult =
  | { ok: true; savedAt?: string; number?: string }
  | { ok: false; message: string };

type Supabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];

type CreditLine = DraftInput["lines"][number] & {
  source_line_id?: string;
  restock_quantity_milli?: number;
};

function invalid(message = "Certaines lignes sont incomplètes."): ActionResult {
  return { ok: false, message };
}

async function persistDraft(supabase: Supabase, draft: DraftInput): Promise<ActionResult> {
  const { lines, ...document } = draft;
  const { error } = await supabase.rpc("billing_save_draft", {
    p_document: document,
    p_lines: lines,
  });
  if (error) return { ok: false, message: billingErrorMessage(error) };
  return { ok: true, savedAt: new Date().toISOString() };
}

/** Enregistrement automatique d'un brouillon (devis ou facture). */
export async function saveDraft(input: unknown): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) {
    const errors = Object.values(firstErrors(parsed.error));
    return invalid(errors[0] ?? undefined);
  }
  return persistDraft(supabase, parsed.data);
}

/**
 * Émission : enregistre la dernière version du brouillon puis appelle
 * billing_issue_document (numéro, copies figées, coûts, stock) dans une
 * seule transaction. Un second appel (double appui, nouvelle tentative)
 * renvoie le numéro déjà attribué sans rien refaire.
 */
export async function issueDocument(input: unknown): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) {
    const errors = Object.values(firstErrors(parsed.error));
    return invalid(errors[0] ?? undefined);
  }
  const draft = parsed.data;
  if (!draft.customer_id) return invalid("Choisissez un client.");
  if (draft.lines.length === 0) return invalid("Ajoutez au moins une ligne.");

  const { data: existing } = await supabase
    .from("billing_documents")
    .select("status, number")
    .eq("id", draft.id)
    .maybeSingle();
  if (!existing || existing.status === "draft") {
    const saved = await persistDraft(supabase, draft);
    if (!saved.ok) return saved;
  }
  return issueById(supabase, draft.id);
}

async function issueById(supabase: Supabase, id: string): Promise<ActionResult> {
  const { data, error } = await supabase.rpc("billing_issue_document", {
    p_document_id: id,
  });
  if (error) return { ok: false, message: billingErrorMessage(error) };
  return { ok: true, number: data[0]?.issued_number };
}

/** Émission d'un brouillon déjà enregistré (avoir en brouillon). */
export async function issueSavedDocument(id: string): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  return issueById(supabase, id);
}

export async function deleteDraft(id: string): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("billing_documents")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) return { ok: false, message: billingErrorMessage(error) };
  if (!data.length) return { ok: false, message: "Ce brouillon n'existe plus ou a été émis." };
  redirect("/facturation/documents?onglet=brouillons&ok=supprime");
}

/**
 * Copie les lignes d'un document dans un nouveau brouillon. `replacing` :
 * facture refaite après annulation (identifiant imposé, conditions de
 * paiement et notes reprises, mention « Annule et remplace » en tête).
 */
async function copyIntoDraft(
  supabase: Supabase,
  sourceId: string,
  kind: "invoice" | "quote",
  linkToSource: boolean,
  replacing?: { id: string; mention: string },
): Promise<{ id: string } | { message: string }> {
  const [{ data: source }, { data: lines }] = await Promise.all([
    supabase
      .from("billing_documents")
      .select("id, kind, status, customer_id, notes, payment_terms_text")
      .eq("id", sourceId)
      .maybeSingle(),
    supabase
      .from("billing_document_lines")
      .select("*")
      .eq("document_id", sourceId)
      .order("position"),
  ]);
  if (!source) return { message: "Document introuvable." };
  if (source.kind === "credit_note") return { message: "Un avoir ne peut pas être dupliqué." };

  // Les lignes de produits reprennent le coût actuel du catalogue à l'émission.
  const id = replacing?.id ?? crypto.randomUUID();
  const keep = linkToSource || replacing !== undefined;
  const draft: DraftInput = {
    id,
    kind,
    customer_id: source.customer_id,
    source_document_id: linkToSource ? source.id : null,
    issue_date: todayParis(),
    sale_date: null,
    due_date: null,
    payment_terms_text: keep ? source.payment_terms_text : "",
    notes: (replacing ? [replacing.mention, source.notes].filter(Boolean).join("\n") : keep ? source.notes : "").slice(0, 2000),
    lines: (lines ?? []).map((l) => ({
      product_id: l.product_id,
      designation: l.designation,
      reference: l.reference,
      unit: l.unit,
      quantity_milli: l.quantity_milli,
      unit_price_cents: l.unit_price_cents,
      discount_bp: l.discount_bp,
      vat_rate_bp: l.vat_rate_bp,
      unit_cost_cents: l.product_id ? null : l.unit_cost_cents,
    })),
  };
  const saved = await persistDraft(supabase, draft);
  if (!saved.ok) return { message: saved.message };
  return { id };
}

/** Nouvelle commande à partir d'une précédente (facture ou devis). */
export async function duplicateDocument(sourceId: string): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const result = await copyIntoDraft(supabase, sourceId, "invoice", false);
  if ("message" in result) return { ok: false, message: result.message };
  redirect(`/facturation/documents/${result.id}/modifier`);
}

/** Devis → facture, sans ressaisie. Une seule facture par devis. */
export async function convertQuote(quoteId: string): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const { data: quote } = await supabase
    .from("billing_documents")
    .select("kind, status")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote || quote.kind !== "quote" || quote.status === "draft") {
    return { ok: false, message: "Seul un devis émis peut être transformé en facture." };
  }
  const { data: existing } = await supabase
    .from("billing_documents")
    .select("id, status")
    .eq("source_document_id", quoteId)
    .eq("kind", "invoice")
    .limit(1)
    .maybeSingle();
  if (existing) {
    redirect(
      existing.status === "draft"
        ? `/facturation/documents/${existing.id}/modifier`
        : `/facturation/documents/${existing.id}`,
    );
  }
  if (quote.status === "declined" || quote.status === "converted") {
    return { ok: false, message: "Ce devis est refusé ou déjà facturé." };
  }
  const result = await copyIntoDraft(supabase, quoteId, "invoice", true);
  if ("message" in result) return { ok: false, message: result.message };
  redirect(`/facturation/documents/${result.id}/modifier`);
}

export async function setQuoteStatus(
  quoteId: string,
  status: "issued" | "accepted" | "declined",
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("billing_documents")
    .update({ status })
    .eq("id", quoteId)
    .eq("kind", "quote")
    .in("status", ["issued", "accepted", "declined"])
    .select("id");
  if (error) return { ok: false, message: billingErrorMessage(error) };
  if (!data.length) return { ok: false, message: "Ce devis ne peut plus changer de statut." };
  redirect(`/facturation/documents/${quoteId}?ok=statut`);
}

/**
 * Avoir sur une facture : lignes reprises de la facture (quantité et prix
 * crédités, quantité revenue en stock), plus un éventuel geste commercial.
 * Enregistré puis émis dans la foulée ; l'identifiant fourni par le
 * formulaire rend l'opération sûre en cas de double envoi.
 */
export async function createCreditNote(input: unknown): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = creditNoteSchema.safeParse(input);
  if (!parsed.success) return invalid("Vérifiez les quantités et montants saisis.");
  return issueCreditNote(supabase, parsed.data);
}

/**
 * Corriger ou annuler une facture émise. Elle ne peut être ni modifiée ni
 * supprimée (numérotation continue, obligation légale) : un avoir total
 * l'annule (marchandise remise en stock si demandé), puis, pour une
 * correction, un brouillon reprend toutes ses lignes, à corriger et émettre.
 * Rejouable sans doublon (double appui, réseau coupé) : identifiants fixés
 * par la page, avoir et brouillon déjà créés ne sont pas refaits.
 */
export async function cancelInvoice(input: unknown): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = cancelInvoiceSchema.safeParse(input);
  if (!parsed.success) return invalid("Demande invalide : rechargez la page.");
  const { invoice_id, credit_id, replacement_id, restock, reason } = parsed.data;

  const [{ data: invoice }, { data: credit }] = await Promise.all([
    supabase.from("billing_documents").select("kind, status, number").eq("id", invoice_id).maybeSingle(),
    supabase.from("billing_documents").select("status").eq("id", credit_id).maybeSingle(),
  ]);
  if (!invoice || invoice.kind !== "invoice" || invoice.status !== "issued") {
    return invalid("Seule une facture émise peut être corrigée ou annulée.");
  }

  if (!credit || credit.status === "draft") {
    const [{ data: lines }, credited] = await Promise.all([
      supabase
        .from("billing_document_lines")
        .select("id, product_id, quantity_milli, unit_price_cents")
        .eq("document_id", invoice_id)
        .order("position"),
      creditedQuantities(invoice_id),
    ]);
    const creditLines = remainingCreditLines(lines ?? [], credited, restock);
    if (creditLines.length === 0) {
      return invalid(
        "Cette facture est déjà entièrement annulée par avoir. Pour la refaire, utilisez « Dupliquer en nouvelle facture ».",
      );
    }
    const issued = await issueCreditNote(supabase, {
      id: credit_id,
      invoice_id,
      issue_date: todayParis(),
      notes: [`Annule la facture ${invoice.number}.`, reason].filter(Boolean).join(" "),
      lines: creditLines,
      gesture: null,
    });
    if (!issued.ok) return issued;
  }

  if (!replacement_id) redirect(`/facturation/documents/${credit_id}?ok=annulee`);

  const { data: existing } = await supabase
    .from("billing_documents")
    .select("id")
    .eq("id", replacement_id)
    .maybeSingle();
  if (!existing) {
    const copy = await copyIntoDraft(supabase, invoice_id, "invoice", false, {
      id: replacement_id,
      mention: `Annule et remplace la facture ${invoice.number}.`,
    });
    if ("message" in copy) {
      return invalid(
        `La facture est annulée (avoir émis) mais le nouveau brouillon n'a pas pu être préparé (${copy.message}). Utilisez « Dupliquer en nouvelle facture » sur la facture d'origine.`,
      );
    }
  }
  redirect(`/facturation/documents/${replacement_id}/modifier?ok=corriger`);
}

/** Enregistre puis émet un avoir (validé). Un avoir déjà émis n'est pas refait. */
async function issueCreditNote(supabase: Supabase, credit: CreditNoteInput): Promise<ActionResult> {
  const { data: already } = await supabase
    .from("billing_documents")
    .select("status, number")
    .eq("id", credit.id)
    .maybeSingle();
  if (already && already.status !== "draft") return { ok: true, number: already.number ?? undefined };

  const [{ data: invoice }, { data: sourceLines }, credited] = await Promise.all([
    supabase
      .from("billing_documents")
      .select("id, kind, status, customer_id")
      .eq("id", credit.invoice_id)
      .maybeSingle(),
    supabase.from("billing_document_lines").select("*").eq("document_id", credit.invoice_id),
    creditedQuantities(credit.invoice_id),
  ]);
  if (!invoice || invoice.kind !== "invoice" || invoice.status !== "issued") {
    return invalid("Un avoir porte sur une facture émise.");
  }
  const byId = new Map((sourceLines ?? []).map((l) => [l.id, l]));
  const lines: CreditLine[] = [];
  for (const line of credit.lines) {
    if (line.quantity_milli === 0) continue;
    const source = byId.get(line.source_line_id);
    if (!source) return invalid("Une ligne ne correspond pas à la facture.");
    const remaining = source.quantity_milli - (credited.get(source.id) ?? 0);
    if (line.quantity_milli > remaining) {
      return invalid(`« ${source.designation} » : la quantité créditée dépasse la quantité restante.`);
    }
    if (line.unit_price_cents > source.unit_price_cents) {
      return invalid(`« ${source.designation} » : le prix crédité dépasse le prix facturé.`);
    }
    if (line.restock_quantity_milli > 0 && !source.product_id) {
      return invalid(`« ${source.designation} » n'est pas un produit du catalogue : pas de retour en stock.`);
    }
    lines.push({
      product_id: source.product_id,
      source_line_id: source.id,
      designation: source.designation,
      reference: source.reference,
      unit: source.unit,
      quantity_milli: line.quantity_milli,
      restock_quantity_milli: line.restock_quantity_milli,
      unit_price_cents: line.unit_price_cents,
      discount_bp: source.discount_bp,
      vat_rate_bp: source.vat_rate_bp,
      unit_cost_cents: null,
    });
  }
  if (credit.gesture) {
    lines.push({
      product_id: null,
      designation: credit.gesture.label,
      reference: "",
      unit: "",
      quantity_milli: 1000,
      unit_price_cents: credit.gesture.amount_cents,
      discount_bp: 0,
      vat_rate_bp: credit.gesture.vat_rate_bp,
      unit_cost_cents: null,
    });
  }
  if (lines.length === 0) return invalid("Indiquez au moins une quantité ou un montant à créditer.");

  const { error } = await supabase.rpc("billing_save_draft", {
    p_document: {
      id: credit.id,
      kind: "credit_note",
      customer_id: invoice.customer_id,
      source_document_id: invoice.id,
      issue_date: credit.issue_date,
      notes: credit.notes,
    },
    p_lines: lines,
  });
  if (error) return { ok: false, message: billingErrorMessage(error) };
  return issueById(supabase, credit.id);
}

/** Complète un coût d'achat inconnu sur une vente émise (donnée privée). */
export async function completeLineCost(
  documentId: string,
  lineId: string,
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const cents = parseEuros(String(formData.get("cost") ?? ""));
  if (cents === null || cents === undefined) {
    return invalid("Indiquez un coût d'achat HT (0 si le produit ne vous a rien coûté).");
  }
  const { error } = await supabase.rpc("billing_complete_line_cost", {
    p_line_id: lineId,
    p_unit_cost_cents: cents,
  });
  if (error) return { ok: false, message: billingErrorMessage(error) };
  redirect(`/facturation/documents/${documentId}?ok=cout`);
}
