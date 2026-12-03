import { describe, expect, it } from "vitest";
import { buildBillingImport, decimalToCents, readErpBillingRows, vatForFamily } from "./billing";

const header = "Référence,Description,Famille du produit,Standard Prix U. (HT),Prix de Revient";

describe("import des produits dans la facturation", () => {
  it("montants de l'export : arrondi exact au centime, 0 = absent", () => {
    expect(decimalToCents("10.115")).toBe(1012);
    expect(decimalToCents("10.114")).toBe(1011);
    expect(decimalToCents("4,2")).toBe(420);
    expect(decimalToCents("139.990")).toBe(13999);
    expect(decimalToCents("0.00")).toBeNull();
    expect(decimalToCents("0.000")).toBeNull();
    expect(decimalToCents("")).toBeNull();
    expect(decimalToCents("abc")).toBeNull();
  });

  it("TVA par famille principale", () => {
    expect(vatForFamily("BOISSONS / ENERGY DRINK")).toBe(550);
    expect(vatForFamily("Alcool / Vin")).toBe(2000);
    expect(vatForFamily("SURGELES / VIANDE")).toBe(550);
    expect(vatForFamily("BONBON / VRAC")).toBe(2000);
    expect(vatForFamily("LÉGUMES FRAIS")).toBe(550);
    expect(vatForFamily("INCONNUE")).toBeNull();
  });

  it("libellé ERP, prix d'achat lu, prix absent importé à 0, coût 0 = inconnu", () => {
    const rows = readErpBillingRows(
      [
        header,
        "02878,PEPSI ZERO FR 12 x 50CL,BOISSONS,0.00,10.115",
        "00001,SAMOSSA BOEUF  20 x 20 SACHETS,SURGELES / VIANDE,150.07,139.990",
        "02988,FUZETEA 50CL,BOISSONS,0.00,0.000",
        "09999,ARTICLE MYSTERE,INCONNUE,1.00,0.50",
      ].join("\r\n"),
    );
    const plan = buildBillingImport(rows);
    expect(plan.products).toEqual([
      expect.objectContaining({ reference: "02878", name: "PEPSI ZERO FR 12 x 50CL", sale_price_cents: 0, purchase_price_cents: 1012, vat_rate_bp: 550 }),
      expect.objectContaining({ reference: "00001", name: "SAMOSSA BOEUF 20 x 20 SACHETS", sale_price_cents: 15007, purchase_price_cents: 13999 }),
      expect.objectContaining({ reference: "02988", sale_price_cents: 0, purchase_price_cents: null }),
    ]);
    expect(plan.skipped).toEqual([expect.objectContaining({ reference: "09999", reason: expect.stringContaining("TVA") })]);
  });

  it("référence en double : un produit, au prix le plus haut, autres prix signalés", () => {
    const plan = buildBillingImport(
      readErpBillingRows(
        [
          header,
          "00831,CRAZY TIGER BOISSON ENERGISANTE 6 x 1L,BOISSONS / ENERGY DRINK,7.00,8.940",
          "00831,CRAZY TIGER BOISSON ENERGISANTE 6 x 1L,BOISSONS / ENERGY DRINK,9.99,8.940",
          "00831,CRAZY TIGER BOISSON ENERGISANTE 6 x 1L,BOISSONS / ENERGY DRINK,10.99,8.940",
        ].join("\n"),
      ),
    );
    expect(plan.duplicates).toEqual(["00831"]);
    expect(plan.products).toHaveLength(1);
    expect(plan.products[0]).toMatchObject({ sale_price_cents: 1099, purchase_price_cents: 894, otherPrices: [999, 700] });
  });

  it("colonne prix de revient obligatoire", () => {
    expect(() => readErpBillingRows("Référence,Description,Famille du produit,Standard Prix U. (HT)\n1,A,B,1")).toThrow(
      "Prix de Revient",
    );
  });
});
