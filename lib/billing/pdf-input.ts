import type { CompanyInfo, CustomerInfo } from "./company";
import type { VatBreakdownRow } from "./compute";
import type { PdfInput, PdfLine } from "./pdf";

/**
 * Passage des lignes de la base au PDF du client : chaque champ est recopié
 * nommément. Les coûts d'achat (unit_cost_cents, line_cost_cents…) et les
 * marges présents dans les lignes ne sont jamais transmis.
 */

type DocumentRow = {
  kind: string;
  status: string;
  number: string | null;
  issue_date: string;
  sale_date: string | null;
  due_date: string | null;
  payment_terms_text: string;
  notes: string;
  total_ht_cents: number;
  total_vat_cents: number;
  total_ttc_cents: number;
  vat_breakdown: unknown;
  customer_snapshot: unknown;
  company_snapshot: unknown;
};

type LineRow = {
  designation: string;
  reference: string;
  unit: string;
  quantity_milli: number;
  unit_price_cents: number;
  discount_bp: number;
  vat_rate_bp: number;
  line_net_cents: number;
};

function pickLine(line: LineRow): PdfLine {
  return {
    designation: line.designation,
    reference: line.reference,
    unit: line.unit,
    quantity_milli: line.quantity_milli,
    unit_price_cents: line.unit_price_cents,
    discount_bp: line.discount_bp,
    vat_rate_bp: line.vat_rate_bp,
    line_net_cents: line.line_net_cents,
  };
}

const COMPANY_FIELDS = [
  "legal_name", "trade_name", "legal_form", "share_capital", "address_line", "postal_code",
  "city", "country", "siren", "siret", "rcs", "vat_number", "email", "phone", "iban", "bic",
  "vat_regime", "vat_on_debits", "operation_category", "payment_terms_text",
  "late_penalty_text", "recovery_fee_text", "early_payment_text", "invoice_footer",
] as const satisfies readonly (keyof CompanyInfo)[];

const CUSTOMER_FIELDS = [
  "kind", "name", "contact_name", "email", "phone", "address_line", "postal_code", "city",
  "country", "siren", "vat_number",
] as const satisfies readonly (keyof CustomerInfo)[];

function pick<T>(source: unknown, fields: readonly string[], fallback: Record<string, unknown>): T {
  const record = (source ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    fields.map((f) => [f, record[f] ?? fallback[f] ?? ""]),
  ) as T;
}

const companyFallback = { vat_regime: "normal", vat_on_debits: false, operation_category: "goods", country: "France" };
const customerFallback = { kind: "company", country: "France" };

/**
 * Document émis : copies figées. Brouillon : réglages et fiche client
 * actuels (aperçu marqué « brouillon »).
 */
export function toPdfInput(
  doc: DocumentRow,
  lines: readonly LineRow[],
  current: { company: unknown; customer: unknown },
  source?: { number: string | null; issue_date: string } | null,
): PdfInput {
  const issued = doc.status !== "draft";
  return {
    kind: doc.kind as PdfInput["kind"],
    number: issued ? doc.number : null,
    issueDate: doc.issue_date,
    saleDate: doc.sale_date,
    dueDate: doc.due_date,
    company: pick<CompanyInfo>(issued ? doc.company_snapshot : current.company, COMPANY_FIELDS, companyFallback),
    customer: pick<CustomerInfo>(
      issued ? doc.customer_snapshot : current.customer,
      CUSTOMER_FIELDS,
      customerFallback,
    ),
    lines: lines.map(pickLine),
    totalHt: doc.total_ht_cents,
    totalVat: doc.total_vat_cents,
    totalTtc: doc.total_ttc_cents,
    vatBreakdown: (Array.isArray(doc.vat_breakdown) ? doc.vat_breakdown : []).map(
      (row: VatBreakdownRow) => ({
        rate_bp: row.rate_bp,
        base_cents: row.base_cents,
        vat_cents: row.vat_cents,
      }),
    ),
    paymentTermsText: doc.payment_terms_text,
    notes: doc.notes,
    source: source?.number ? { number: source.number, issueDate: source.issue_date } : null,
  };
}
