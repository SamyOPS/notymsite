import type { Metadata } from "next";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { CardLink, CardList, Money, MonthSwitcher, billingMessage } from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { listExpenses } from "@/lib/billing/data";
import { formatDate, monthLabel, resolveMonth } from "@/lib/billing/dates";
import { formatEuros } from "@/lib/billing/money";
import { expenseCategoryLabel } from "@/lib/billing/status";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Dépenses" };

export default async function ExpensesPage({ searchParams }: PageProps<"/facturation/depenses">) {
  await requireAdmin();
  const params = await searchParams;
  const month = resolveMonth(params.mois);
  const expenses = await listExpenses(month);
  const total = expenses.reduce((sum, e) => sum + e.amount_cents - e.vat_cents, 0);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Dépenses"
        description="Dépenses d'exploitation (hors achats de marchandises, comptés dans le coût des produits vendus)."
        actions={<ButtonLink href="/facturation/depenses/nouvelle">Ajouter une dépense</ButtonLink>}
      />
      <SavedNotice message={billingMessage(params.ok)} />
      <MonthSwitcher month={month} pathname="/facturation/depenses" />
      <p className="text-body">
        Dépenses de {monthLabel(month)} (hors TVA récupérable) : <strong><Money cents={total} /></strong>
      </p>
      {expenses.length ? (
        <CardList>
          {expenses.map((e) => (
            <CardLink
              key={e.id}
              href={`/facturation/depenses/${e.id}`}
              title={e.label || expenseCategoryLabel[e.category as keyof typeof expenseCategoryLabel] || e.category}
              meta={`${formatDate(e.spent_on)} · ${expenseCategoryLabel[e.category as keyof typeof expenseCategoryLabel] ?? e.category}${e.receipt_path ? " · justificatif" : ""}${e.vat_cents ? ` · dont TVA ${formatEuros(e.vat_cents)}` : ""}`}
              aside={<Money cents={e.amount_cents} />}
            />
          ))}
        </CardList>
      ) : (
        <p className="py-8 text-body text-ink-muted">Aucune dépense ce mois-ci.</p>
      )}
    </div>
  );
}
