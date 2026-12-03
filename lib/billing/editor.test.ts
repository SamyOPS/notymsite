import { describe, expect, it } from "vitest";
import { editorToDraft, lineToEditor, parseEditorLine, type EditorLine } from "./editor";
import { draftSchema, expenseSchema, paymentSchema, productSchema, settingsSchema } from "./schemas";

const costs: Record<string, number | null> = { p1: 600, p2: null };
const costOf = (id: string) => costs[id] ?? null;

const free: EditorLine = {
  key: "a",
  product_id: null,
  designation: "Livraison",
  reference: "",
  unit: "",
  quantity: "1",
  unit_price: "15",
  discount: "",
  vat_rate_bp: 2000,
  cost: "",
};

describe("éditeur de brouillon", () => {
  it("ligne produit : coût du catalogue (aperçu)", () => {
    const { line } = parseEditorLine({ ...free, product_id: "p1", quantity: "10", unit_price: "10" }, costOf);
    expect(line).toMatchObject({ quantity_milli: 10000, unit_price_cents: 1000, unit_cost_cents: 600 });
  });

  it("ligne libre : coût vide = inconnu, 0 = nul", () => {
    expect(parseEditorLine(free, costOf).line?.unit_cost_cents).toBeNull();
    expect(parseEditorLine({ ...free, cost: "0" }, costOf).line?.unit_cost_cents).toBe(0);
  });

  it("signale les lignes incomplètes et les écarte de l'enregistrement", () => {
    const { draft, problems } = editorToDraft(
      {
        id: "8f8c3f53-4a4e-4b1e-9d55-1f8b8f0c2a11",
        kind: "invoice",
        customer_id: null,
        source_document_id: null,
        issue_date: "2026-01-15",
        sale_date: "",
        due_date: "",
        payment_terms_text: "",
        notes: "",
        lines: [free, { ...free, key: "b", designation: " ", quantity: "0", unit_price: "abc" }],
      },
      costOf,
    );
    expect(draft.lines).toHaveLength(1);
    expect(problems.get("b")).toEqual(["designation", "quantity", "unit_price"]);
    expect(draftSchema.safeParse(draft).success).toBe(true);
  });

  it("aller-retour base → éditeur", () => {
    const editor = lineToEditor({
      id: "x",
      product_id: null,
      designation: "Remise",
      reference: "",
      unit: "kg",
      quantity_milli: 2500,
      unit_price_cents: 1999,
      discount_bp: 550,
      vat_rate_bp: 550,
      unit_cost_cents: 1200,
    });
    expect(editor).toMatchObject({ quantity: "2,5", unit_price: "19,99", discount: "5,5", cost: "12,00" });
    expect(parseEditorLine(editor, costOf).line).toMatchObject({
      quantity_milli: 2500,
      unit_price_cents: 1999,
      discount_bp: 550,
      unit_cost_cents: 1200,
    });
  });
});

describe("validation serveur", () => {
  it("produit : prix d'achat facultatif (inconnu), prix de vente obligatoire", () => {
    const ok = productSchema.parse({ name: "Eau", purchase_price_cents: "", sale_price_cents: "1,20", vat_rate_bp: "5,5" });
    expect(ok).toMatchObject({ purchase_price_cents: null, sale_price_cents: 120, vat_rate_bp: 550, stock_tracked: false });
    expect(productSchema.safeParse({ name: "Eau", purchase_price_cents: "", sale_price_cents: "", vat_rate_bp: "20" }).success).toBe(false);
  });

  it("paiement : montant positif, date passée", () => {
    const base = {
      id: "8f8c3f53-4a4e-4b1e-9d55-1f8b8f0c2a11",
      invoice_id: "8f8c3f53-4a4e-4b1e-9d55-1f8b8f0c2a12",
      paid_on: "2026-01-20",
      amount_cents: "30",
      method: "virement",
    };
    expect(paymentSchema.parse(base)).toMatchObject({ amount_cents: 3000, kind: "payment" });
    expect(paymentSchema.safeParse({ ...base, amount_cents: "0" }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...base, paid_on: "2999-01-01" }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...base, method: "bitcoin" }).success).toBe(false);
  });

  it("dépense : TVA < montant, justificatif rangé sous l'identifiant de la dépense", () => {
    const id = "8f8c3f53-4a4e-4b1e-9d55-1f8b8f0c2a11";
    const base = { id, spent_on: "2026-01-05", category: "carburant", label: "", amount_cents: "60", vat_cents: "10", receipt_path: "" };
    expect(expenseSchema.parse(base)).toMatchObject({ amount_cents: 6000, vat_cents: 1000, receipt_path: null });
    expect(expenseSchema.safeParse({ ...base, vat_cents: "60" }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, receipt_path: `${id}/abc.webp` }).success).toBe(true);
    expect(
      expenseSchema.safeParse({ ...base, receipt_path: "11111111-1111-4111-8111-111111111111/abc.webp" }).success,
    ).toBe(false);
    expect(expenseSchema.safeParse({ ...base, receipt_path: `${id}/../../x.webp` }).success).toBe(false);
  });

  it("réglages : SIRET contrôlé, champs vides acceptés (rien n'est inventé)", () => {
    const base = {
      vat_regime: "normal",
      operation_category: "goods",
      default_vat_rate_bp: "20",
      payment_terms_days: "30",
      quote_validity_days: "30",
    };
    expect(settingsSchema.safeParse(base).success).toBe(true);
    expect(settingsSchema.safeParse({ ...base, siret: "12345678901234" }).success).toBe(false);
  });
});
