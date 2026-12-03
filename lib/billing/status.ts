/**
 * Statut de paiement d'une facture émise, à partir de son solde
 * (vue billing_invoice_balances) : TTC − avoirs − encaissements nets.
 */

export type PaymentStatus =
  | "paid"
  | "partial"
  | "unpaid"
  | "credited"
  | "overpaid";

export type InvoiceBalance = {
  total_ttc_cents: number;
  credited_cents: number;
  paid_cents: number;
  balance_cents: number;
  due_date: string | null;
};

export type InvoicePaymentState = {
  status: PaymentStatus;
  /** Échéance dépassée avec un reste à payer. */
  overdue: boolean;
};

export function paymentState(
  invoice: InvoiceBalance,
  today: string,
): InvoicePaymentState {
  const due = invoice.total_ttc_cents - invoice.credited_cents;
  let status: PaymentStatus;
  if (invoice.balance_cents < 0) status = "overpaid";
  else if (invoice.balance_cents === 0)
    status = due <= 0 && invoice.paid_cents === 0 ? "credited" : "paid";
  else if (invoice.paid_cents > 0) status = "partial";
  else status = "unpaid";
  const overdue =
    invoice.balance_cents > 0 &&
    invoice.due_date !== null &&
    invoice.due_date < today;
  return { status, overdue };
}

export const paymentStatusLabel: Record<PaymentStatus, string> = {
  paid: "Payée",
  partial: "Partiellement payée",
  unpaid: "Impayée",
  credited: "Annulée par avoir",
  overpaid: "Trop-perçu à rembourser",
};

export const documentKindLabel = {
  invoice: "Facture",
  quote: "Devis",
  credit_note: "Avoir",
} as const;

export type DocumentKind = keyof typeof documentKindLabel;

export const quoteStatusLabel = {
  draft: "Brouillon",
  issued: "Envoyé",
  accepted: "Accepté",
  declined: "Refusé",
  converted: "Facturé",
} as const;

export const paymentMethodLabel = {
  virement: "Virement",
  especes: "Espèces",
  cheque: "Chèque",
  carte: "Carte bancaire",
  prelevement: "Prélèvement",
  autre: "Autre",
} as const;

export type PaymentMethod = keyof typeof paymentMethodLabel;

export const expenseCategoryLabel = {
  loyer: "Loyer et charges",
  transport: "Transport et livraison",
  carburant: "Carburant",
  assurance: "Assurance",
  telecom: "Téléphone et internet",
  fournitures: "Fournitures",
  emballages: "Emballages",
  entretien: "Entretien et réparations",
  frais_bancaires: "Frais bancaires",
  publicite: "Publicité",
  honoraires: "Honoraires (comptable…)",
  impots_taxes: "Impôts et taxes",
  autre: "Autre",
} as const;

export type ExpenseCategory = keyof typeof expenseCategoryLabel;

export const stockMovementLabel = {
  entry: "Entrée",
  sale: "Vente",
  return: "Retour client",
  adjustment: "Correction d'inventaire",
} as const;
