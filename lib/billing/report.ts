/**
 * Relevé mensuel.
 * - Ventes : factures et avoirs selon leur date d'émission.
 * - Encaissements : paiements selon leur date réelle (un paiement de février
 *   pour une facture de janvier compte en février).
 * - Coût des produits vendus : coûts figés sur les factures, moins le coût
 *   des marchandises revenues en stock par avoir. Les achats de stock ne sont
 *   pas des dépenses d'exploitation : ils ne sont comptés qu'une fois, ici,
 *   au moment de la vente.
 */

export type ReportDocument = {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  issue_date: string;
  customer_name: string;
  total_ht_cents: number;
  total_ttc_cents: number;
  total_cost_cents: number;
  cost_complete: boolean;
  total_restock_cost_cents: number;
};

export type ReportLine = {
  document_id: string;
  product_id: string | null;
  designation: string;
  reference: string;
  quantity_milli: number;
  restock_quantity_milli: number;
  line_net_cents: number;
  line_cost_cents: number | null;
  line_restock_cost_cents: number | null;
};

export type ReportPayment = {
  id: string;
  paid_on: string;
  /** payment ou refund */
  kind: string;
  amount_cents: number;
  method: string;
  invoice_number: string;
  customer_name: string;
};

export type ReportExpense = {
  id: string;
  spent_on: string;
  category: string;
  label: string;
  amount_cents: number;
  vat_cents: number;
};

export type InvoiceRow = {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  issue_date: string;
  customer_name: string;
  /** Signé : négatif pour un avoir. */
  sales_ht_cents: number;
  ttc_cents: number;
  cost_cents: number;
  margin_cents: number;
  cost_complete: boolean;
};

export type ProductRow = {
  key: string;
  product_id: string | null;
  designation: string;
  reference: string;
  /** Quantité vendue moins quantité revenue en stock. */
  quantity_milli: number;
  sales_ht_cents: number;
  cost_cents: number;
  margin_cents: number;
  cost_complete: boolean;
};

export type MonthlyReport = {
  /** Ventes HT après remises et avoirs. */
  salesHt: number;
  invoicesHt: number;
  creditNotesHt: number;
  /** Montant facturé TTC, avoirs déduits. */
  invoicedTtc: number;
  /** Coût des produits vendus. */
  cogs: number;
  /** Faux si un coût d'achat manque : marges sous-estimées ou surestimées. */
  costComplete: boolean;
  incompleteCount: number;
  grossMargin: number;
  /** Dépenses d'exploitation (hors TVA récupérable). */
  operatingExpenses: number;
  /** Marge après les dépenses d'exploitation. */
  marginAfterExpenses: number;
  /** Encaissements nets du mois (paiements − remboursements). */
  collected: number;
  byInvoice: InvoiceRow[];
  byProduct: ProductRow[];
  expensesByCategory: { category: string; amount_cents: number }[];
};

export function buildMonthlyReport(input: {
  documents: readonly ReportDocument[];
  lines: readonly ReportLine[];
  payments: readonly ReportPayment[];
  expenses: readonly ReportExpense[];
}): MonthlyReport {
  let invoicesHt = 0;
  let creditNotesHt = 0;
  let invoicedTtc = 0;
  let cogs = 0;
  let incompleteCount = 0;
  const kinds = new Map<string, ReportDocument["kind"]>();

  const byInvoice: InvoiceRow[] = input.documents.map((doc) => {
    kinds.set(doc.id, doc.kind);
    const sign = doc.kind === "credit_note" ? -1 : 1;
    const sales = sign * doc.total_ht_cents;
    // Avoir : seul le coût des marchandises revenues en stock est déduit.
    const cost =
      doc.kind === "credit_note"
        ? -doc.total_restock_cost_cents
        : doc.total_cost_cents;
    if (doc.kind === "credit_note") creditNotesHt += doc.total_ht_cents;
    else invoicesHt += doc.total_ht_cents;
    invoicedTtc += sign * doc.total_ttc_cents;
    cogs += cost;
    if (!doc.cost_complete) incompleteCount += 1;
    return {
      id: doc.id,
      kind: doc.kind,
      number: doc.number,
      issue_date: doc.issue_date,
      customer_name: doc.customer_name,
      sales_ht_cents: sales,
      ttc_cents: sign * doc.total_ttc_cents,
      cost_cents: cost,
      margin_cents: sales - cost,
      cost_complete: doc.cost_complete,
    };
  });
  byInvoice.sort(
    (a, b) =>
      a.issue_date.localeCompare(b.issue_date) ||
      a.number.localeCompare(b.number),
  );

  const products = new Map<string, ProductRow>();
  for (const line of input.lines) {
    const kind = kinds.get(line.document_id);
    if (!kind) continue;
    const key =
      line.product_id ?? `libre:${line.designation.trim().toLowerCase()}`;
    const row = products.get(key) ?? {
      key,
      product_id: line.product_id,
      designation: line.designation,
      reference: line.reference,
      quantity_milli: 0,
      sales_ht_cents: 0,
      cost_cents: 0,
      margin_cents: 0,
      cost_complete: true,
    };
    if (kind === "invoice") {
      row.quantity_milli += line.quantity_milli;
      row.sales_ht_cents += line.line_net_cents;
      if (line.line_cost_cents === null) row.cost_complete = false;
      else row.cost_cents += line.line_cost_cents;
    } else {
      row.quantity_milli -= line.restock_quantity_milli;
      row.sales_ht_cents -= line.line_net_cents;
      if (line.restock_quantity_milli > 0) {
        if (line.line_restock_cost_cents === null) row.cost_complete = false;
        else row.cost_cents -= line.line_restock_cost_cents;
      }
    }
    row.margin_cents = row.sales_ht_cents - row.cost_cents;
    products.set(key, row);
  }
  const byProduct = [...products.values()].sort(
    (a, b) =>
      b.sales_ht_cents - a.sales_ht_cents ||
      a.designation.localeCompare(b.designation, "fr"),
  );

  const collected = input.payments.reduce(
    (sum, p) => sum + (p.kind === "refund" ? -p.amount_cents : p.amount_cents),
    0,
  );

  const categories = new Map<string, number>();
  let operatingExpenses = 0;
  for (const expense of input.expenses) {
    const charge = expense.amount_cents - expense.vat_cents;
    operatingExpenses += charge;
    categories.set(
      expense.category,
      (categories.get(expense.category) ?? 0) + charge,
    );
  }
  const expensesByCategory = [...categories.entries()]
    .map(([category, amount_cents]) => ({ category, amount_cents }))
    .sort((a, b) => b.amount_cents - a.amount_cents);

  const salesHt = invoicesHt - creditNotesHt;
  const grossMargin = salesHt - cogs;
  return {
    salesHt,
    invoicesHt,
    creditNotesHt,
    invoicedTtc,
    cogs,
    costComplete: incompleteCount === 0,
    incompleteCount,
    grossMargin,
    operatingExpenses,
    marginAfterExpenses: grossMargin - operatingExpenses,
    collected,
    byInvoice,
    byProduct,
    expensesByCategory,
  };
}
