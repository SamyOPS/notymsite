import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { billingMessage } from "@/components/billing/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { getDocument } from "@/lib/billing/data";
import { formatDate } from "@/lib/billing/dates";
import { lineToEditor } from "@/lib/billing/editor";
import { DocumentEditor } from "../../document-editor";
import { loadEditorData } from "../../editor-data";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Brouillon" };

export default async function EditDocumentPage({
  params,
  searchParams,
}: PageProps<"/facturation/documents/[id]/modifier">) {
  await requireAdmin();
  const { id } = await params;
  const { ok } = await searchParams;
  const detail = await getDocument(id);
  if (!detail) notFound();
  const { document: doc, lines, source } = detail;
  // Un document émis ne se modifie plus ; un avoir se prépare depuis sa facture.
  if (doc.status !== "draft" || doc.kind === "credit_note") {
    redirect(`/facturation/documents/${id}`);
  }
  const data = await loadEditorData(lines.flatMap((l) => (l.product_id ? [l.product_id] : [])));
  const kind = doc.kind === "quote" ? "quote" : "invoice";

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <AdminPageHeader
        title={kind === "quote" ? "Devis en brouillon" : "Facture en brouillon"}
        back={{ href: "/facturation/documents?onglet=brouillons", label: "Brouillons" }}
      />
      <SavedNotice message={billingMessage(ok)} />
      <DocumentEditor
        initial={{
          id: doc.id,
          kind,
          customer_id: doc.customer_id,
          source_document_id: doc.source_document_id,
          issue_date: doc.issue_date,
          sale_date: doc.sale_date ?? "",
          due_date: doc.due_date ?? "",
          payment_terms_text: doc.payment_terms_text,
          notes: doc.notes,
          lines: lines.map(lineToEditor),
        }}
        persisted
        updatedAt={doc.updated_at}
        customers={data.customers}
        products={data.products}
        franchise={data.settings.vat_regime === "franchise"}
        defaultVatRateBp={data.settings.default_vat_rate_bp}
        paymentTermsDays={data.settings.payment_terms_days}
        missingCompany={data.missingCompany}
        sourceLabel={
          source?.kind === "quote" && source.number
            ? `Facture établie depuis le devis ${source.number} du ${formatDate(source.issue_date)}.`
            : undefined
        }
      />
    </div>
  );
}
