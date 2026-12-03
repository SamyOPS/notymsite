import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeleteForm } from "@/components/admin/form-ui";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { getExpense, getSettings } from "@/lib/billing/data";
import { centsToInput } from "@/lib/billing/money";
import { RECEIPTS_BUCKET } from "@/lib/supabase/env";
import { deleteExpense } from "../actions";
import { ExpenseForm } from "../expense-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Dépense" };

export default async function ExpensePage({ params }: PageProps<"/facturation/depenses/[id]">) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  const [expense, settings] = await Promise.all([getExpense(id), getSettings()]);
  if (!expense) notFound();

  // Bucket privé : lien signé valable 10 minutes, jamais d'URL publique.
  let receiptUrl: string | null = null;
  if (expense.receipt_path) {
    const { data } = await supabase.storage.from(RECEIPTS_BUCKET).createSignedUrl(expense.receipt_path, 600);
    receiptUrl = data?.signedUrl ?? null;
  }
  const isPdf = expense.receipt_path?.endsWith(".pdf") ?? false;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Dépense"
        back={{ href: `/facturation/depenses?mois=${expense.spent_on.slice(0, 7)}`, label: "Dépenses" }}
      />
      {receiptUrl && (
        <a href={receiptUrl} target="_blank" rel="noreferrer" className="self-start text-label underline underline-offset-4">
          Ouvrir le justificatif{isPdf ? " (PDF)" : ""}
        </a>
      )}
      <ExpenseForm
        expenseId={expense.id}
        initial={{
          spent_on: expense.spent_on,
          category: expense.category,
          label: expense.label,
          amount_cents: centsToInput(expense.amount_cents),
          vat_cents: expense.vat_cents ? centsToInput(expense.vat_cents) : "",
          receipt_path: expense.receipt_path ?? "",
        }}
        receiptUrl={isPdf ? null : receiptUrl}
        franchise={settings.vat_regime === "franchise"}
      />
      <DeleteForm action={deleteExpense.bind(null, expense.id)} confirmMessage="Supprimer cette dépense et son justificatif ?" />
    </div>
  );
}
