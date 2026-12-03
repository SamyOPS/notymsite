import type { Metadata } from "next";
import { CardLink, CardList, Kpi, Money, MonthSwitcher, PaymentBadge, Section, kindLabel } from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { getMonthlyReport, openInvoices, recentDrafts, totalOutstanding } from "@/lib/billing/data";
import { formatDate, monthLabel, resolveMonth } from "@/lib/billing/dates";
import { formatEuros } from "@/lib/billing/money";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Accueil" };

export default async function BillingHomePage({ searchParams }: PageProps<"/facturation">) {
  await requireAdmin();
  const params = await searchParams;
  const month = resolveMonth(params.mois);
  const [{ report, outstanding, overdue }, allOutstanding, drafts, open] = await Promise.all([
    getMonthlyReport(month),
    totalOutstanding(),
    recentDrafts(),
    openInvoices(),
  ]);
  const late = open.filter((d) => d.state?.overdue).slice(0, 5);
  const invoices = report.byInvoice.filter((d) => d.kind === "invoice").length;
  const credits = report.byInvoice.length - invoices;
  const label = monthLabel(month);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-h2">Accueil</h1>
        <MonthSwitcher month={month} pathname="/facturation" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <ButtonLink href="/facturation/documents/nouveau" size="lg" className="w-full sm:w-auto">
          Créer une facture
        </ButtonLink>
        <div className="grid grid-cols-2 gap-3 sm:flex">
          <ButtonLink href="/facturation/paiements/nouveau" variant="secondary" className="whitespace-normal text-center">
            Enregistrer un paiement
          </ButtonLink>
          <ButtonLink href="/facturation/depenses/nouvelle" variant="secondary" className="whitespace-normal text-center">
            Ajouter une dépense
          </ButtonLink>
        </div>
      </div>

      <section aria-label={`Chiffres de ${label}`} className="grid gap-px border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          emphasis
          label="Marge brute"
          value={report.grossMargin}
          href={`/facturation/releve?mois=${month}`}
          detail={
            <>
              Ventes HT {formatEuros(report.salesHt)} − coût des produits vendus {formatEuros(report.cogs)}
            </>
          }
          warning={
            report.costComplete
              ? undefined
              : `Marge incomplète : ${report.incompleteCount} document${report.incompleteCount > 1 ? "s" : ""} avec un coût d'achat inconnu.`
          }
        />
        <Kpi
          label="Montant facturé (TTC)"
          value={report.invoicedTtc}
          href={`/facturation/documents?onglet=factures&mois=${month}`}
          detail={`${invoices} facture${invoices > 1 ? "s" : ""}${credits ? `, ${credits} avoir${credits > 1 ? "s" : ""} déduit${credits > 1 ? "s" : ""}` : ""}`}
        />
        <Kpi
          label="Montant encaissé"
          value={report.collected}
          href={`/facturation/paiements?mois=${month}`}
          detail="Paiements reçus ce mois-ci, quelle que soit la date de la facture."
        />
        <Kpi
          label="Reste à recevoir"
          value={outstanding}
          href="/facturation/documents?onglet=factures&filtre=a-encaisser"
          detail={
            <>
              Sur les factures de {label}
              {overdue > 0 && <>, dont {formatEuros(overdue)} en retard</>}. Toutes périodes : {formatEuros(allOutstanding)}.
            </>
          }
        />
      </section>

      {drafts.length > 0 && (
        <Section title="Brouillons à reprendre">
          <CardList>
            {drafts.map((d) => (
              <CardLink
                key={d.id}
                href={d.kind === "credit_note" ? `/facturation/documents/${d.id}` : `/facturation/documents/${d.id}/modifier`}
                title={`${kindLabel(d.kind)} · ${d.customer_name}`}
                meta={`Modifié le ${formatDate(d.updated_at.slice(0, 10))}`}
                aside={<Money cents={d.total_ttc_cents} />}
              />
            ))}
          </CardList>
        </Section>
      )}

      {late.length > 0 && (
        <Section title="Factures en retard">
          <CardList>
            {late.map((d) => (
              <CardLink
                key={d.id}
                href={`/facturation/documents/${d.id}`}
                title={`${d.number} · ${d.customer_name}`}
                meta={`Échéance le ${formatDate(d.due_date)}`}
                badges={<PaymentBadge state={d.state} />}
                aside={<Money cents={d.balance?.balance_cents ?? 0} />}
              />
            ))}
          </CardList>
        </Section>
      )}
    </div>
  );
}
