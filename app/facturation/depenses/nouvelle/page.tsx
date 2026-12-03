import type { Metadata } from "next";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { getSettings } from "@/lib/billing/data";
import { todayParis } from "@/lib/billing/dates";
import { ExpenseForm } from "../expense-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Ajouter une dépense" };

export default async function NewExpensePage() {
  await requireAdmin();
  const settings = await getSettings();
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title="Ajouter une dépense" back={{ href: "/facturation/depenses", label: "Dépenses" }} />
      <ExpenseForm
        expenseId={crypto.randomUUID()}
        initial={{ spent_on: todayParis(), category: "autre" }}
        receiptUrl={null}
        franchise={settings.vat_regime === "franchise"}
      />
    </div>
  );
}
