import type { Metadata } from "next";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { todayParis } from "@/lib/billing/dates";
import { DocumentEditor } from "../document-editor";
import { loadEditorData } from "../editor-data";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Nouvelle facture" };

export default async function NewDocumentPage({
  searchParams,
}: PageProps<"/facturation/documents/nouveau">) {
  await requireAdmin();
  const params = await searchParams;
  const kind = params.type === "devis" ? "quote" : "invoice";
  const data = await loadEditorData();
  const customerId =
    typeof params.client === "string" && data.customers.some((c) => c.id === params.client)
      ? params.client
      : null;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <AdminPageHeader
        title={kind === "quote" ? "Nouveau devis" : "Nouvelle facture"}
        back={{ href: "/facturation/documents", label: "Documents" }}
      />
      <DocumentEditor
        initial={{
          id: crypto.randomUUID(),
          kind,
          customer_id: customerId,
          source_document_id: null,
          issue_date: todayParis(),
          sale_date: "",
          due_date: "",
          payment_terms_text: "",
          notes: "",
          lines: [],
        }}
        persisted={false}
        updatedAt={null}
        customers={data.customers}
        products={data.products}
        franchise={data.settings.vat_regime === "franchise"}
        defaultVatRateBp={data.settings.default_vat_rate_bp}
        paymentTermsDays={data.settings.payment_terms_days}
        missingCompany={data.missingCompany}
      />
    </div>
  );
}
