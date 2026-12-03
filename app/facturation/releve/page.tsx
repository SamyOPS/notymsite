import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageHeader } from "@/components/admin/page-header";
import { CardLink, CardList, Money, MonthSwitcher, Section } from "@/components/billing/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { cn } from "@/lib/cn";
import { getMonthlyReport } from "@/lib/billing/data";
import { formatDate, monthLabel, resolveMonth } from "@/lib/billing/dates";
import { formatQuantity } from "@/lib/billing/money";
import { csvDetails } from "@/lib/billing/report-csv";
import { expenseCategoryLabel, paymentMethodLabel } from "@/lib/billing/status";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Relevé mensuel" };

function Line({ label, cents, strong, sign }: { label: string; cents: number; strong?: boolean; sign?: "−" | "=" }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-2", strong && "border-t border-ink font-bold")}>
      <dt>
        {sign && <span className="inline-block w-5 text-ink-muted">{sign}</span>}
        {label}
      </dt>
      <dd>
        <Money cents={cents} />
      </dd>
    </div>
  );
}

export default async function ReportPage({ searchParams }: PageProps<"/facturation/releve">) {
  await requireAdmin();
  const params = await searchParams;
  const month = resolveMonth(params.mois);
  const { report, payments, expenses } = await getMonthlyReport(month);
  const label = monthLabel(month);

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <AdminPageHeader
        title="Relevé mensuel"
        description="Ventes selon la date d'émission des factures et avoirs ; encaissements selon la date réelle des paiements."
      />
      <MonthSwitcher month={month} pathname="/facturation/releve" />

      <Section title={`Marges de ${label}`}>
        <dl className="border border-line px-4 text-body">
          <Line label="Ventes HT après remises et avoirs" cents={report.salesHt} />
          <Line label="Coût des produits vendus" cents={report.cogs} sign="−" />
          <Line label="Marge brute" cents={report.grossMargin} strong sign="=" />
          <Line label="Dépenses d'exploitation" cents={report.operatingExpenses} sign="−" />
          <Line label="Marge après les dépenses d'exploitation" cents={report.marginAfterExpenses} strong sign="=" />
        </dl>
        {!report.costComplete && (
          <p className="border-2 border-danger p-3 text-body font-semibold text-danger">
            Marge incomplète : {report.incompleteCount} document{report.incompleteCount > 1 ? "s ont" : " a"} au moins une
            ligne sans coût d&apos;achat (comptée sans coût). Complétez-les depuis la facture concernée.
          </p>
        )}
        <dl className="grid gap-px border border-line bg-line text-body sm:grid-cols-2">
          <div className="bg-surface p-4">
            <dt className="text-caption text-ink-muted">Montant facturé TTC (avoirs déduits)</dt>
            <dd className="text-body-lg font-bold"><Money cents={report.invoicedTtc} /></dd>
          </div>
          <div className="bg-surface p-4">
            <dt className="text-caption text-ink-muted">Encaissé en {label}</dt>
            <dd className="text-body-lg font-bold"><Money cents={report.collected} /></dd>
          </div>
        </dl>
      </Section>

      <Section title="Export CSV">
        <ul className="flex flex-wrap gap-2">
          {csvDetails.map((d) => (
            <li key={d.value}>
              <a
                href={`/facturation/releve/export?mois=${month}&detail=${d.value}`}
                className="inline-flex min-h-11 items-center rounded-pill px-4 text-label ring-1 ring-line hover:bg-teal-soft"
                download
              >
                {d.label}
              </a>
            </li>
          ))}
        </ul>
        <p className="text-caption text-ink-muted">Fichiers privés (coûts et marges) : à ne pas transmettre aux clients.</p>
      </Section>

      <Section title="Détail par facture">
        {report.byInvoice.length ? (
          <CardList>
            {report.byInvoice.map((d) => (
              <CardLink
                key={d.id}
                href={`/facturation/documents/${d.id}`}
                title={`${d.number} · ${d.customer_name}`}
                meta={
                  <>
                    {formatDate(d.issue_date)} · HT <Money cents={d.sales_ht_cents} /> · coût <Money cents={d.cost_cents} />
                    {!d.cost_complete && <span className="font-semibold text-danger"> · coût incomplet</span>}
                  </>
                }
                aside={<Money cents={d.margin_cents} />}
              />
            ))}
          </CardList>
        ) : (
          <p className="text-body text-ink-muted">Aucune facture ni avoir émis ce mois-ci.</p>
        )}
      </Section>

      <Section title="Détail par produit">
        {report.byProduct.length ? (
          <CardList>
            {report.byProduct.map((p) => (
              <li key={p.key} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {p.product_id ? (
                      <Link href={`/facturation/produits/${p.product_id}`} className="underline-offset-4 hover:underline">
                        {p.designation}
                      </Link>
                    ) : (
                      p.designation
                    )}
                  </p>
                  <p className="text-caption text-ink-muted">
                    Qté {formatQuantity(p.quantity_milli)} · HT <Money cents={p.sales_ht_cents} /> · coût <Money cents={p.cost_cents} />
                    {!p.cost_complete && <span className="font-semibold text-danger"> · coût incomplet</span>}
                  </p>
                </div>
                <Money cents={p.margin_cents} className="font-semibold" />
              </li>
            ))}
          </CardList>
        ) : (
          <p className="text-body text-ink-muted">Aucune vente ce mois-ci.</p>
        )}
      </Section>

      <Section title={`Encaissements de ${label}`}>
        {payments.length ? (
          <CardList>
            {payments.map((p) => (
              <CardLink
                key={p.id}
                href={`/facturation/documents/${p.invoice_id}`}
                title={`${p.customer_name} · ${p.invoice_number}`}
                meta={`${formatDate(p.paid_on)} · ${paymentMethodLabel[p.method as keyof typeof paymentMethodLabel] ?? p.method}`}
                aside={<Money cents={p.kind === "refund" ? -p.amount_cents : p.amount_cents} />}
              />
            ))}
          </CardList>
        ) : (
          <p className="text-body text-ink-muted">Aucun encaissement ce mois-ci.</p>
        )}
      </Section>

      <Section title="Dépenses d'exploitation par catégorie">
        {report.expensesByCategory.length ? (
          <dl className="border border-line px-4 text-body">
            {report.expensesByCategory.map((e) => (
              <Line
                key={e.category}
                label={expenseCategoryLabel[e.category as keyof typeof expenseCategoryLabel] ?? e.category}
                cents={e.amount_cents}
              />
            ))}
          </dl>
        ) : (
          <p className="text-body text-ink-muted">
            Aucune dépense ce mois-ci.{" "}
            <Link href="/facturation/depenses/nouvelle" className="underline underline-offset-4">
              Ajouter une dépense
            </Link>
          </p>
        )}
        {expenses.length > 0 && (
          <Link href={`/facturation/depenses?mois=${month}`} className="text-label underline underline-offset-4">
            Voir les {expenses.length} dépense{expenses.length > 1 ? "s" : ""}
          </Link>
        )}
      </Section>
    </div>
  );
}
