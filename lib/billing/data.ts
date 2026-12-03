import "server-only";
import { requireAdmin } from "@/lib/admin/auth";
import type { Json, Tables, Views } from "@/types/database";
import type { CompanyInfo, CustomerInfo } from "./company";
import type { VatBreakdownRow } from "./compute";
import { monthRange, todayParis } from "./dates";
import {
  buildMonthlyReport,
  type ReportDocument,
  type ReportExpense,
  type ReportLine,
  type ReportPayment,
} from "./report";
import { paymentState, type InvoicePaymentState } from "./status";

/**
 * Lectures de la facturation. Chaque fonction vérifie la session
 * administrateur ; la RLS protège de toute façon chaque table.
 */

export type Settings = Tables<"billing_settings">;
export type Customer = Tables<"billing_customers">;
export type Product = Tables<"billing_products">;
export type BillingDocument = Tables<"billing_documents">;
export type DocumentLine = Tables<"billing_document_lines">;
export type Payment = Tables<"billing_payments">;
export type Expense = Tables<"billing_expenses">;
export type StockMovement = Tables<"billing_stock_movements">;
export type Balance = Views<"billing_invoice_balances">;

const PAGE_SIZE = 30;

export function asCompany(value: Json | Settings | null): CompanyInfo {
  return value as unknown as CompanyInfo;
}

export function asCustomer(value: Json | Customer | null): CustomerInfo {
  return value as unknown as CustomerInfo;
}

export function asVatBreakdown(value: Json): VatBreakdownRow[] {
  return Array.isArray(value) ? (value as unknown as VatBreakdownRow[]) : [];
}

/** Nom du client : copie figée pour un document émis, fiche sinon. */
export function documentCustomerName(
  doc: Pick<BillingDocument, "customer_snapshot"> & {
    customer?: { name: string } | null;
  },
): string {
  const snapshot = doc.customer_snapshot as { name?: string } | null;
  return snapshot?.name ?? doc.customer?.name ?? "Client à choisir";
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_,()]/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

export async function getSettings(): Promise<Settings> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("billing_settings")
    .select("*")
    .eq("id", 1)
    .single();
  if (error) throw new Error(`Réglages illisibles : ${error.message}`);
  return data;
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export async function listCustomers(q = ""): Promise<Customer[]> {
  const { supabase } = await requireAdmin();
  let query = supabase
    .from("billing_customers")
    .select("*")
    .eq("archived", false)
    .order("name")
    .limit(500);
  const term = escapeLike(q);
  if (term) {
    query = query.or(
      `name.ilike.%${term}%,contact_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%,city.ilike.%${term}%`,
    );
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

export async function getCustomer(id: string): Promise<Customer | null> {
  const { supabase } = await requireAdmin();
  const { data } = await supabase
    .from("billing_customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  return data;
}

export type InvoiceWithBalance = BillingDocument & {
  balance: Balance | null;
  state: InvoicePaymentState | null;
};

function withBalances(
  docs: BillingDocument[],
  balances: Balance[],
  today: string,
): InvoiceWithBalance[] {
  const byId = new Map(balances.map((b) => [b.invoice_id, b]));
  return docs.map((doc) => {
    const balance = byId.get(doc.id) ?? null;
    return {
      ...doc,
      balance,
      state:
        balance && doc.kind === "invoice" && doc.status === "issued"
          ? paymentState({ ...balance, due_date: doc.due_date }, today)
          : null,
    };
  });
}

async function balancesFor(ids: string[]): Promise<Balance[]> {
  if (ids.length === 0) return [];
  const { supabase } = await requireAdmin();
  const result: Balance[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("billing_invoice_balances")
      .select("*")
      .in("invoice_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    result.push(...data);
  }
  return result;
}

export async function getCustomerActivity(customerId: string) {
  const { supabase } = await requireAdmin();
  const { data: docs, error } = await supabase
    .from("billing_documents")
    .select("*")
    .eq("customer_id", customerId)
    .order("issue_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  const invoiceIds = docs
    .filter((d) => d.kind === "invoice" && d.status === "issued")
    .map((d) => d.id);
  const [balances, payments] = await Promise.all([
    balancesFor(invoiceIds),
    invoiceIds.length
      ? supabase
          .from("billing_payments")
          .select("*")
          .in("invoice_id", invoiceIds)
          .order("paid_on", { ascending: false })
          .then(({ data }) => data ?? [])
      : Promise.resolve([] as Payment[]),
  ]);
  const documents = withBalances(docs, balances, todayParis());
  const balance = balances.reduce((sum, b) => sum + b.balance_cents, 0);
  const numbers = new Map(docs.map((d) => [d.id, d.number ?? ""]));
  return {
    documents,
    payments: payments.map((p) => ({ ...p, invoice_number: numbers.get(p.invoice_id) ?? "" })),
    balance,
  };
}

// ---------------------------------------------------------------------------
// Produits et stock
// ---------------------------------------------------------------------------

export type ProductWithStock = Product & { stock_milli: number | null };

export async function listProducts(
  q = "",
  { includeArchived = false } = {},
): Promise<ProductWithStock[]> {
  const { supabase } = await requireAdmin();
  let query = supabase.from("billing_products").select("*").order("name").limit(1000);
  if (!includeArchived) query = query.eq("archived", false);
  const term = escapeLike(q);
  if (term) query = query.or(`name.ilike.%${term}%,reference.ilike.%${term}%`);
  const [{ data, error }, { data: stock }] = await Promise.all([
    query,
    supabase.from("billing_product_stock").select("*").limit(5000),
  ]);
  if (error) throw new Error(error.message);
  const stockById = new Map((stock ?? []).map((s) => [s.product_id, s.stock_milli]));
  return data.map((p) => ({
    ...p,
    stock_milli: p.stock_tracked ? (stockById.get(p.id) ?? 0) : null,
  }));
}

export type MovementWithDocument = StockMovement & {
  document: { id: string; number: string | null; kind: string } | null;
};

export async function getProduct(id: string) {
  const { supabase } = await requireAdmin();
  const [{ data: product }, { data: movements }, { data: stock }] = await Promise.all([
    supabase.from("billing_products").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("billing_stock_movements")
      .select("*, line:billing_document_lines(document:billing_documents(id, number, kind))")
      .eq("product_id", id)
      .order("moved_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("billing_product_stock").select("stock_milli").eq("product_id", id).maybeSingle(),
  ]);
  if (!product) return null;
  return {
    product,
    stockMilli: stock?.stock_milli ?? 0,
    movements: (movements ?? []).map(({ line, ...m }) => ({
      ...m,
      document: line?.document ?? null,
    })) as MovementWithDocument[],
  };
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export type DocumentTab = "factures" | "devis" | "avoirs" | "brouillons";
export type InvoiceFilter = "toutes" | "a-encaisser" | "en-retard" | "payees";

export type DocumentListItem = InvoiceWithBalance & { customer_name: string };

export async function listDocuments(options: {
  tab: DocumentTab;
  q?: string;
  month?: string | null;
  filter?: InvoiceFilter;
  page?: number;
}) {
  const { supabase } = await requireAdmin();
  const page = Math.max(1, options.page ?? 1);
  let query = supabase
    .from("billing_documents")
    .select("*, customer:billing_customers(name)", { count: "exact" });

  if (options.tab === "brouillons") query = query.eq("status", "draft");
  else {
    query = query
      .eq("kind", options.tab === "factures" ? "invoice" : options.tab === "devis" ? "quote" : "credit_note")
      .neq("status", "draft");
  }
  if (options.month) {
    const { from, to } = monthRange(options.month);
    query = query.gte("issue_date", from).lt("issue_date", to);
  }
  const term = escapeLike(options.q ?? "");
  if (term) {
    query = query.or(`number.ilike.%${term}%,customer_snapshot->>name.ilike.%${term}%`);
  }

  // Filtres de paiement : appliqués après lecture des soldes.
  const filter = options.tab === "factures" ? (options.filter ?? "toutes") : "toutes";
  if (filter !== "toutes") {
    const { data, error } = await query
      .order("issue_date", { ascending: false })
      .order("number", { ascending: false })
      .limit(1000);
    if (error) throw new Error(error.message);
    const today = todayParis();
    const items = withBalances(data, await balancesFor(data.map((d) => d.id)), today).filter(
      (d) =>
        filter === "payees"
          ? d.state?.status === "paid"
          : filter === "en-retard"
            ? d.state?.overdue
            : (d.balance?.balance_cents ?? 0) > 0,
    );
    const total = items.length;
    return {
      items: items
        .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
        .map((d) => ({ ...d, customer_name: documentCustomerName(d) })) as DocumentListItem[],
      total,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    };
  }

  const { data, error, count } = await query
    .order(options.tab === "brouillons" ? "updated_at" : "issue_date", { ascending: false })
    .order("number", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  const items = withBalances(
    data,
    options.tab === "factures" ? await balancesFor(data.map((d) => d.id)) : [],
    todayParis(),
  ).map((d) => ({ ...d, customer_name: documentCustomerName(d) })) as DocumentListItem[];
  const total = count ?? items.length;
  return { items, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function getDocument(id: string) {
  const { supabase } = await requireAdmin();
  const { data: doc } = await supabase
    .from("billing_documents")
    .select("*, customer:billing_customers(*)")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return null;
  const [{ data: lines }, { data: related }, { data: payments }, balances, source] =
    await Promise.all([
      supabase
        .from("billing_document_lines")
        .select("*")
        .eq("document_id", id)
        .order("position"),
      // Avoirs d'une facture, facture issue d'un devis.
      supabase
        .from("billing_documents")
        .select("id, kind, status, number, issue_date, total_ttc_cents")
        .eq("source_document_id", id)
        .order("issue_date"),
      supabase.from("billing_payments").select("*").eq("invoice_id", id).order("paid_on"),
      doc.kind === "invoice" && doc.status === "issued" ? balancesFor([id]) : Promise.resolve([]),
      doc.source_document_id
        ? supabase
            .from("billing_documents")
            .select("id, kind, number, issue_date")
            .eq("id", doc.source_document_id)
            .maybeSingle()
            .then(({ data }) => data)
        : Promise.resolve(null),
    ]);
  const balance = balances[0] ?? null;
  return {
    document: doc,
    customer: doc.customer,
    lines: lines ?? [],
    related: related ?? [],
    payments: payments ?? [],
    balance,
    state: balance ? paymentState({ ...balance, due_date: doc.due_date }, todayParis()) : null,
    source,
  };
}

export type DocumentDetail = NonNullable<Awaited<ReturnType<typeof getDocument>>>;

/** Quantités déjà créditées, par ligne de facture (avoirs émis). */
export async function creditedQuantities(invoiceId: string): Promise<Map<string, number>> {
  const { supabase } = await requireAdmin();
  const { data: credits } = await supabase
    .from("billing_documents")
    .select("id")
    .eq("source_document_id", invoiceId)
    .eq("kind", "credit_note")
    .eq("status", "issued");
  const ids = (credits ?? []).map((c) => c.id);
  const result = new Map<string, number>();
  if (ids.length === 0) return result;
  const { data: lines } = await supabase
    .from("billing_document_lines")
    .select("source_line_id, quantity_milli")
    .in("document_id", ids);
  for (const line of lines ?? []) {
    if (!line.source_line_id) continue;
    result.set(line.source_line_id, (result.get(line.source_line_id) ?? 0) + line.quantity_milli);
  }
  return result;
}

/** Factures avec un reste à payer (choix d'une facture pour un paiement). */
export async function openInvoices(q = ""): Promise<DocumentListItem[]> {
  const { supabase } = await requireAdmin();
  const { data: open, error } = await supabase
    .from("billing_invoice_balances")
    .select("*")
    .gt("balance_cents", 0)
    .limit(1000);
  if (error) throw new Error(error.message);
  if (open.length === 0) return [];
  const docs: BillingDocument[] = [];
  const ids = open.map((b) => b.invoice_id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase
      .from("billing_documents")
      .select("*")
      .in("id", ids.slice(i, i + 200));
    docs.push(...(data ?? []));
  }
  const term = (q.trim() ? q : "").toLowerCase();
  return withBalances(docs, open, todayParis())
    .map((d) => ({ ...d, customer_name: documentCustomerName(d) }))
    .filter(
      (d) =>
        !term ||
        d.customer_name.toLowerCase().includes(term) ||
        (d.number ?? "").toLowerCase().includes(term),
    )
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
}

// ---------------------------------------------------------------------------
// Paiements et dépenses
// ---------------------------------------------------------------------------

export type PaymentListItem = Payment & {
  invoice_number: string;
  customer_name: string;
};

export async function listPayments(month: string): Promise<PaymentListItem[]> {
  const { supabase } = await requireAdmin();
  const { from, to } = monthRange(month);
  const { data, error } = await supabase
    .from("billing_payments")
    .select("*, invoice:billing_documents(number, customer_snapshot)")
    .gte("paid_on", from)
    .lt("paid_on", to)
    .order("paid_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return data.map(({ invoice, ...p }) => ({
    ...p,
    invoice_number: invoice?.number ?? "",
    customer_name: invoice ? documentCustomerName(invoice) : "",
  }));
}

export async function listExpenses(month: string): Promise<Expense[]> {
  const { supabase } = await requireAdmin();
  const { from, to } = monthRange(month);
  const { data, error } = await supabase
    .from("billing_expenses")
    .select("*")
    .gte("spent_on", from)
    .lt("spent_on", to)
    .order("spent_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  return data;
}

export async function getExpense(id: string): Promise<Expense | null> {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("billing_expenses").select("*").eq("id", id).maybeSingle();
  return data;
}

// ---------------------------------------------------------------------------
// Relevé mensuel et accueil
// ---------------------------------------------------------------------------

export async function getMonthlyReport(month: string) {
  const { supabase } = await requireAdmin();
  const { from, to } = monthRange(month);

  const { data: docs, error } = await supabase
    .from("billing_documents")
    .select(
      "id, kind, number, issue_date, customer_snapshot, total_ht_cents, total_ttc_cents, total_cost_cents, cost_complete, total_restock_cost_cents, due_date, status",
    )
    .in("kind", ["invoice", "credit_note"])
    .eq("status", "issued")
    .gte("issue_date", from)
    .lt("issue_date", to)
    .limit(1000);
  if (error) throw new Error(error.message);

  const documents: ReportDocument[] = docs.map((d) => ({
    id: d.id,
    kind: d.kind as ReportDocument["kind"],
    number: d.number ?? "",
    issue_date: d.issue_date,
    customer_name: documentCustomerName(d),
    total_ht_cents: d.total_ht_cents,
    total_ttc_cents: d.total_ttc_cents,
    total_cost_cents: d.total_cost_cents,
    cost_complete: d.cost_complete,
    total_restock_cost_cents: d.total_restock_cost_cents,
  }));

  const lines: ReportLine[] = [];
  const ids = documents.map((d) => d.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error: linesError } = await supabase
      .from("billing_document_lines")
      .select(
        "document_id, product_id, designation, reference, quantity_milli, restock_quantity_milli, line_net_cents, line_cost_cents, line_restock_cost_cents",
      )
      .in("document_id", ids.slice(i, i + 100))
      .limit(10000);
    if (linesError) throw new Error(linesError.message);
    lines.push(...data);
  }

  const [payments, expenses, balances] = await Promise.all([
    listPayments(month),
    listExpenses(month),
    balancesFor(docs.filter((d) => d.kind === "invoice").map((d) => d.id)),
  ]);

  const report = buildMonthlyReport({
    documents,
    lines,
    payments: payments.map(
      (p): ReportPayment => ({
        id: p.id,
        paid_on: p.paid_on,
        kind: p.kind as ReportPayment["kind"],
        amount_cents: p.amount_cents,
        method: p.method,
        invoice_number: p.invoice_number,
        customer_name: p.customer_name,
      }),
    ),
    expenses: expenses as ReportExpense[],
  });

  const today = todayParis();
  const dueByInvoice = new Map(docs.map((d) => [d.id, d.due_date]));
  let outstanding = 0;
  let overdue = 0;
  for (const b of balances) {
    if (b.balance_cents <= 0) continue;
    outstanding += b.balance_cents;
    const due = dueByInvoice.get(b.invoice_id);
    if (due && due < today) overdue += b.balance_cents;
  }

  return { report, payments, expenses, outstanding, overdue, balances };
}

/** Reste à recevoir sur l'ensemble des factures émises. */
export async function totalOutstanding(): Promise<number> {
  const { supabase } = await requireAdmin();
  const { data } = await supabase
    .from("billing_invoice_balances")
    .select("balance_cents")
    .gt("balance_cents", 0)
    .limit(5000);
  return (data ?? []).reduce((sum, b) => sum + b.balance_cents, 0);
}

export async function recentDrafts(limit = 5) {
  const { supabase } = await requireAdmin();
  const { data } = await supabase
    .from("billing_documents")
    .select("*, customer:billing_customers(name)")
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .limit(limit);
  return (data ?? []).map((d) => ({ ...d, customer_name: documentCustomerName(d) }));
}
