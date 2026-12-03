import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { creditedQuantities, documentCustomerName, getDocument, getSettings } from "@/lib/billing/data";
import { todayParis } from "@/lib/billing/dates";
import { CreditNoteForm } from "./credit-note-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Créer un avoir" };

export default async function CreditNotePage({ params }: PageProps<"/facturation/documents/[id]/avoir">) {
  await requireAdmin();
  const { id } = await params;
  const [detail, credited, settings] = await Promise.all([getDocument(id), creditedQuantities(id), getSettings()]);
  if (!detail) notFound();
  const { document: doc, lines } = detail;
  if (doc.kind !== "invoice" || doc.status !== "issued") redirect(`/facturation/documents/${id}`);
  const remainingTtc = doc.total_ttc_cents - (detail.balance?.credited_cents ?? 0);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <AdminPageHeader
        title="Créer un avoir"
        back={{ href: `/facturation/documents/${id}`, label: `Facture ${doc.number}` }}
        description={`Facture ${doc.number} · ${documentCustomerName(doc)}`}
      />
      <CreditNoteForm
        creditId={crypto.randomUUID()}
        invoiceId={doc.id}
        today={todayParis()}
        franchise={settings.vat_regime === "franchise"}
        remainingTtc={remainingTtc}
        lines={lines.map((l) => ({
          id: l.id,
          designation: l.designation,
          isProduct: l.product_id !== null,
          quantity_milli: l.quantity_milli,
          remaining_milli: l.quantity_milli - (credited.get(l.id) ?? 0),
          unit_price_cents: l.unit_price_cents,
          discount_bp: l.discount_bp,
          vat_rate_bp: l.vat_rate_bp,
        }))}
      />
    </div>
  );
}
