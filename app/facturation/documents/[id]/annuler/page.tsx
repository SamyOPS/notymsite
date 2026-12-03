import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { computeTotals } from "@/lib/billing/compute";
import { creditedQuantities, documentCustomerName, getDocument } from "@/lib/billing/data";
import { formatEuros } from "@/lib/billing/money";
import { CancelInvoiceForm } from "./cancel-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Corriger ou annuler une facture" };

export default async function CancelInvoicePage({
  params,
  searchParams,
}: PageProps<"/facturation/documents/[id]/annuler">) {
  await requireAdmin();
  const { id } = await params;
  const correct = (await searchParams).corriger === "1";
  const [detail, credited] = await Promise.all([getDocument(id), creditedQuantities(id)]);
  if (!detail) notFound();
  const { document: doc, lines, balance } = detail;
  if (doc.kind !== "invoice" || doc.status !== "issued") redirect(`/facturation/documents/${id}`);

  // Ce que l'avoir reprendra : tout ce qui n'a pas déjà été crédité.
  const remaining = lines.flatMap((l) => {
    const quantity = l.quantity_milli - (credited.get(l.id) ?? 0);
    return quantity > 0 ? [{ ...l, quantity_milli: quantity }] : [];
  });
  const amount = computeTotals(remaining).totalTtc;
  const paid = balance?.paid_cents ?? 0;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <AdminPageHeader
        title={correct ? "Corriger la facture" : "Annuler la facture"}
        back={{ href: `/facturation/documents/${id}`, label: `Facture ${doc.number}` }}
        description={`Facture ${doc.number} · ${documentCustomerName(doc)} · ${formatEuros(doc.total_ttc_cents)} TTC`}
      />
      {remaining.length === 0 ? (
        <p className="bg-wheat-soft p-4 text-body text-wheat-ink">
          Cette facture est déjà entièrement annulée par avoir. Pour la refaire, utilisez « Dupliquer en nouvelle
          facture » sur la facture.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-3 text-body">
            <p>
              Une facture émise ne peut être ni modifiée ni supprimée : la loi impose une numérotation continue, sans
              trou. On l&apos;annule donc par un <strong>avoir de {formatEuros(amount)} TTC</strong>, qui porte son
              propre numéro et remet son solde à zéro.
            </p>
            {correct && (
              <p>
                Une <strong>nouvelle facture en brouillon</strong> reprend ensuite toutes ses lignes : corrigez ce qui
                doit l&apos;être, puis émettez-la. Elle portera le numéro suivant et la mention « Annule et remplace la
                facture {doc.number} ».
              </p>
            )}
            {paid > 0 && (
              <p className="bg-wheat-soft p-4 text-wheat-ink">
                {formatEuros(paid)} ont déjà été encaissés sur cette facture : après l&apos;annulation, enregistrez le
                remboursement sur cette facture{correct ? ", puis le paiement sur la nouvelle" : ""}.
              </p>
            )}
          </div>
          <CancelInvoiceForm
            invoiceId={doc.id}
            creditId={crypto.randomUUID()}
            replacementId={correct ? crypto.randomUUID() : null}
            number={doc.number ?? ""}
            amountTtc={amount}
            hasProducts={remaining.some((l) => l.product_id !== null)}
          />
        </>
      )}
    </div>
  );
}
