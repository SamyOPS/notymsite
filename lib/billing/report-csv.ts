import { csvAmount, csvQuantity, toCsv, type CsvCell } from "./csv";
import { formatDate } from "./dates";
import type { MonthlyReport, ReportExpense, ReportPayment } from "./report";
import { expenseCategoryLabel, paymentMethodLabel } from "./status";

export type CsvDetail = "synthese" | "factures" | "produits" | "encaissements" | "depenses";

export const csvDetails: { value: CsvDetail; label: string }[] = [
  { value: "synthese", label: "Synthèse" },
  { value: "factures", label: "Détail par facture" },
  { value: "produits", label: "Détail par produit" },
  { value: "encaissements", label: "Encaissements" },
  { value: "depenses", label: "Dépenses" },
];

/** Fichier CSV du relevé mensuel (privé : contient coûts et marges). */
export function reportCsv(
  detail: CsvDetail,
  month: string,
  report: MonthlyReport,
  payments: readonly ReportPayment[],
  expenses: readonly ReportExpense[],
): string {
  let rows: CsvCell[][];
  switch (detail) {
    case "factures":
      rows = [
        ["Date", "Numéro", "Type", "Client", "Ventes HT", "TTC", "Coût des produits vendus", "Marge brute", "Coût complet"],
        ...report.byInvoice.map((d) => [
          formatDate(d.issue_date),
          d.number,
          d.kind === "credit_note" ? "Avoir" : "Facture",
          d.customer_name,
          csvAmount(d.sales_ht_cents),
          csvAmount(d.ttc_cents),
          csvAmount(d.cost_cents),
          csvAmount(d.margin_cents),
          d.cost_complete ? "oui" : "non",
        ]),
      ];
      break;
    case "produits":
      rows = [
        ["Produit", "Référence", "Quantité nette", "Ventes HT", "Coût des produits vendus", "Marge brute", "Coût complet"],
        ...report.byProduct.map((p) => [
          p.designation,
          p.reference,
          csvQuantity(p.quantity_milli),
          csvAmount(p.sales_ht_cents),
          csvAmount(p.cost_cents),
          csvAmount(p.margin_cents),
          p.cost_complete ? "oui" : "non",
        ]),
      ];
      break;
    case "encaissements":
      rows = [
        ["Date", "Facture", "Client", "Type", "Moyen", "Montant"],
        ...payments.map((p) => [
          formatDate(p.paid_on),
          p.invoice_number,
          p.customer_name,
          p.kind === "refund" ? "Remboursement" : "Paiement",
          paymentMethodLabel[p.method as keyof typeof paymentMethodLabel] ?? p.method,
          csvAmount(p.kind === "refund" ? -p.amount_cents : p.amount_cents),
        ]),
      ];
      break;
    case "depenses":
      rows = [
        ["Date", "Catégorie", "Libellé", "Montant payé", "TVA récupérable", "Dépense retenue"],
        ...expenses.map((e) => [
          formatDate(e.spent_on),
          expenseCategoryLabel[e.category as keyof typeof expenseCategoryLabel] ?? e.category,
          e.label,
          csvAmount(e.amount_cents),
          csvAmount(e.vat_cents),
          csvAmount(e.amount_cents - e.vat_cents),
        ]),
      ];
      break;
    default:
      rows = [
        ["Mois", month],
        ["Ventes HT après remises et avoirs", csvAmount(report.salesHt)],
        ["Coût des produits vendus", csvAmount(report.cogs)],
        ["Marge brute", csvAmount(report.grossMargin)],
        ["Dépenses d'exploitation", csvAmount(report.operatingExpenses)],
        ["Marge après les dépenses d'exploitation", csvAmount(report.marginAfterExpenses)],
        ["Montant facturé TTC (avoirs déduits)", csvAmount(report.invoicedTtc)],
        ["Encaissements du mois", csvAmount(report.collected)],
        ["Coûts d'achat complets", report.costComplete ? "oui" : `non (${report.incompleteCount} document(s))`],
      ];
  }
  return toCsv(rows);
}
