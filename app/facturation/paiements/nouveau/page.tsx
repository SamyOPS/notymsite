import type { Metadata } from "next";
import { AdminPageHeader } from "@/components/admin/page-header";
import { CardLink, CardList, Money, PaymentBadge, SearchBox } from "@/components/billing/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { documentCustomerName, getDocument, openInvoices } from "@/lib/billing/data";
import { formatDate, todayParis } from "@/lib/billing/dates";
import { centsToInput, formatEuros } from "@/lib/billing/money";
import { PaymentForm } from "../payment-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Enregistrer un paiement" };

export default async function NewPaymentPage({ searchParams }: PageProps<"/facturation/paiements/nouveau">) {
  await requireAdmin();
  const params = await searchParams;
  const invoiceId = typeof params.facture === "string" && /^[0-9a-f-]{36}$/.test(params.facture) ? params.facture : null;
  const refund = params.type === "remboursement";

  if (!invoiceId) {
    const q = typeof params.q === "string" ? params.q : "";
    const invoices = await openInvoices(q);
    return (
      <div className="flex flex-col gap-6">
        <AdminPageHeader
          title="Enregistrer un paiement"
          back={{ href: "/facturation/paiements", label: "Paiements" }}
          description="Choisissez la facture réglée."
        />
        <SearchBox action="/facturation/paiements/nouveau" defaultValue={q} placeholder="Numéro ou client…" />
        {invoices.length ? (
          <CardList>
            {invoices.map((d) => (
              <CardLink
                key={d.id}
                href={`/facturation/paiements/nouveau?facture=${d.id}`}
                title={`${d.number} · ${d.customer_name}`}
                meta={`${formatDate(d.issue_date)}${d.due_date ? ` · échéance ${formatDate(d.due_date)}` : ""}`}
                badges={<PaymentBadge state={d.state} />}
                aside={
                  <span className="flex flex-col items-end">
                    <Money cents={d.balance?.balance_cents ?? 0} />
                    <span className="text-caption font-normal text-ink-muted">sur {formatEuros(d.total_ttc_cents)}</span>
                  </span>
                }
              />
            ))}
          </CardList>
        ) : (
          <p className="py-8 text-body text-ink-muted">{q ? "Aucune facture trouvée." : "Aucune facture en attente de paiement."}</p>
        )}
      </div>
    );
  }

  const detail = await getDocument(invoiceId);
  const doc = detail?.document;
  const balance = detail?.balance;
  if (!doc || doc.kind !== "invoice" || doc.status !== "issued" || !balance) {
    return (
      <div className="flex flex-col gap-6">
        <AdminPageHeader title="Enregistrer un paiement" back={{ href: "/facturation/paiements", label: "Paiements" }} />
        <p className="text-body">Cette facture est introuvable ou n&apos;est pas émise.</p>
      </div>
    );
  }
  const due = refund ? Math.max(0, -balance.balance_cents) : Math.max(0, balance.balance_cents);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={refund ? "Enregistrer un remboursement" : "Enregistrer un paiement"}
        back={{ href: `/facturation/documents/${doc.id}`, label: `Facture ${doc.number}` }}
        description={
          <>
            {doc.number} · {documentCustomerName(doc)} · total {formatEuros(doc.total_ttc_cents)} ·{" "}
            {refund ? "à rembourser" : "reste à payer"} <strong>{formatEuros(due)}</strong>
          </>
        }
      />
      {due === 0 ? (
        <p className="text-body">{refund ? "Rien à rembourser sur cette facture." : "Cette facture est déjà réglée."}</p>
      ) : (
        <PaymentForm
          paymentId={crypto.randomUUID()}
          invoiceId={doc.id}
          kind={refund ? "refund" : "payment"}
          defaultAmount={centsToInput(due)}
          today={todayParis()}
        />
      )}
    </div>
  );
}
