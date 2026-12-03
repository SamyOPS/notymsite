import type { Metadata } from "next";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { CardLink, CardList, Money, MonthSwitcher, billingMessage } from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { listPayments } from "@/lib/billing/data";
import { formatDate, monthLabel, resolveMonth } from "@/lib/billing/dates";
import { paymentMethodLabel } from "@/lib/billing/status";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Paiements" };

export default async function PaymentsPage({ searchParams }: PageProps<"/facturation/paiements">) {
  await requireAdmin();
  const params = await searchParams;
  const month = resolveMonth(params.mois);
  const payments = await listPayments(month);
  const total = payments.reduce((sum, p) => sum + (p.kind === "refund" ? -p.amount_cents : p.amount_cents), 0);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Paiements"
        description="Encaissements par date de paiement réelle."
        actions={<ButtonLink href="/facturation/paiements/nouveau">Enregistrer un paiement</ButtonLink>}
      />
      <SavedNotice message={billingMessage(params.ok)} />
      <MonthSwitcher month={month} pathname="/facturation/paiements" />
      <p className="text-body">
        Encaissé en {monthLabel(month)} : <strong><Money cents={total} /></strong>
      </p>
      {payments.length ? (
        <CardList>
          {payments.map((p) => (
            <CardLink
              key={p.id}
              href={`/facturation/documents/${p.invoice_id}`}
              title={`${p.customer_name} · ${p.invoice_number}`}
              meta={`${formatDate(p.paid_on)} · ${paymentMethodLabel[p.method as keyof typeof paymentMethodLabel] ?? p.method}${p.kind === "refund" ? " · remboursement" : ""}`}
              aside={<Money cents={p.kind === "refund" ? -p.amount_cents : p.amount_cents} />}
            />
          ))}
        </CardList>
      ) : (
        <p className="py-8 text-body text-ink-muted">Aucun paiement ce mois-ci.</p>
      )}
    </div>
  );
}
