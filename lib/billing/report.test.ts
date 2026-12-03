import { describe, expect, it } from "vitest";
import { csvAmount, csvQuantity, toCsv } from "./csv";
import { buildMonthlyReport, type ReportDocument, type ReportLine } from "./report";
import { reportCsv } from "./report-csv";

const invoice: ReportDocument = {
  id: "f1",
  kind: "invoice",
  number: "F-2026-0001",
  issue_date: "2026-01-15",
  customer_name: "Client Test",
  total_ht_cents: 10000,
  total_ttc_cents: 10000,
  total_cost_cents: 6000,
  cost_complete: true,
  total_restock_cost_cents: 0,
};

const invoiceLine: ReportLine = {
  document_id: "f1",
  product_id: "p1",
  designation: "Produit test",
  reference: "",
  quantity_milli: 10000,
  restock_quantity_milli: 0,
  line_net_cents: 10000,
  line_cost_cents: 6000,
  line_restock_cost_cents: 0,
};

describe("relevé mensuel", () => {
  it("janvier : ventes 100 €, coût 60 €, marge brute 40 €, encaissé 30 €", () => {
    const report = buildMonthlyReport({
      documents: [invoice],
      lines: [invoiceLine],
      payments: [
        { id: "a", paid_on: "2026-01-20", kind: "payment", amount_cents: 3000, method: "virement", invoice_number: "F-2026-0001", customer_name: "Client Test" },
      ],
      expenses: [{ id: "e", spent_on: "2026-01-05", category: "carburant", label: "", amount_cents: 1200, vat_cents: 200 }],
    });
    expect(report.salesHt).toBe(10000);
    expect(report.cogs).toBe(6000);
    expect(report.grossMargin).toBe(4000);
    expect(report.collected).toBe(3000);
    // Dépense : 12 € payés dont 2 € de TVA récupérable → 10 €.
    expect(report.operatingExpenses).toBe(1000);
    expect(report.marginAfterExpenses).toBe(3000);
    expect(report.byProduct).toEqual([
      expect.objectContaining({ product_id: "p1", quantity_milli: 10000, sales_ht_cents: 10000, cost_cents: 6000, margin_cents: 4000 }),
    ]);
  });

  it("avoir : remboursement commercial (sans retour) ≠ retour physique", () => {
    const commercial = buildMonthlyReport({
      documents: [{ ...invoice, id: "a1", kind: "credit_note", number: "A-1", total_ht_cents: 1000, total_ttc_cents: 1000, total_cost_cents: 600, total_restock_cost_cents: 0 }],
      lines: [{ ...invoiceLine, document_id: "a1", quantity_milli: 1000, restock_quantity_milli: 0, line_net_cents: 1000, line_cost_cents: 600, line_restock_cost_cents: 0 }],
      payments: [],
      expenses: [],
    });
    // Le client garde la marchandise : seules les ventes baissent.
    expect(commercial.salesHt).toBe(-1000);
    expect(commercial.cogs).toBe(0);
    expect(commercial.byProduct[0]?.quantity_milli).toBe(0);

    const physical = buildMonthlyReport({
      documents: [{ ...invoice, id: "a2", kind: "credit_note", number: "A-2", total_ht_cents: 1000, total_ttc_cents: 1000, total_cost_cents: 600, total_restock_cost_cents: 600 }],
      lines: [{ ...invoiceLine, document_id: "a2", quantity_milli: 1000, restock_quantity_milli: 1000, line_net_cents: 1000, line_cost_cents: 600, line_restock_cost_cents: 600 }],
      payments: [],
      expenses: [],
    });
    expect(physical.cogs).toBe(-600);
    expect(physical.grossMargin).toBe(-400);
    expect(physical.byProduct[0]?.quantity_milli).toBe(-1000);
  });

  it("signale une marge incomplète", () => {
    const report = buildMonthlyReport({
      documents: [{ ...invoice, cost_complete: false, total_cost_cents: 0 }],
      lines: [{ ...invoiceLine, line_cost_cents: null }],
      payments: [],
      expenses: [],
    });
    expect(report.costComplete).toBe(false);
    expect(report.incompleteCount).toBe(1);
    expect(report.byProduct[0]?.cost_complete).toBe(false);
  });

  it("encaissements nets des remboursements", () => {
    const report = buildMonthlyReport({
      documents: [],
      lines: [],
      payments: [
        { id: "1", paid_on: "2026-02-10", kind: "payment", amount_cents: 7000, method: "especes", invoice_number: "F", customer_name: "C" },
        { id: "2", paid_on: "2026-02-20", kind: "refund", amount_cents: 2000, method: "virement", invoice_number: "F", customer_name: "C" },
      ],
      expenses: [],
    });
    expect(report.collected).toBe(5000);
  });
});

describe("CSV", () => {
  it("séparateur « ; », BOM, CRLF, montants à virgule", () => {
    const csv = toCsv([
      ["Client", "Montant"],
      ["Dupont; fils", csvAmount(123456)],
      ['Le "Bon" coin', csvAmount(-500)],
    ]);
    expect(csv).toBe('﻿Client;Montant\r\n"Dupont; fils";1234,56\r\n"Le ""Bon"" coin";-5,00\r\n');
  });

  it("neutralise les formules, pas les nombres négatifs", () => {
    expect(toCsv([["=SOMME(A1)", "-5,00", "+33 6"]])).toBe("﻿'=SOMME(A1);-5,00;'+33 6\r\n");
    expect(csvQuantity(2500)).toBe("2,5");
    expect(csvQuantity(-1000)).toBe("-1");
  });

  it("synthèse avec les libellés exacts", () => {
    const report = buildMonthlyReport({ documents: [invoice], lines: [invoiceLine], payments: [], expenses: [] });
    const csv = reportCsv("synthese", "2026-01", report, [], []);
    expect(csv).toContain("Ventes HT après remises et avoirs;100,00");
    expect(csv).toContain("Coût des produits vendus;60,00");
    expect(csv).toContain("Marge brute;40,00");
    expect(csv).toContain("Marge après les dépenses d'exploitation;40,00");
    expect(csv).not.toMatch(/bénéfice/i);
  });
});
