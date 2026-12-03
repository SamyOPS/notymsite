import { describe, expect, it } from "vitest";
import {
  centsToInput,
  formatEuros,
  formatPercent,
  formatQuantity,
  lineCostCents,
  lineNetCents,
  marginRateBp,
  parseEuros,
  parsePercent,
  parseQuantity,
  quantityToInput,
  roundDiv,
  vatCents,
} from "./money";

const nbsp = (s: string) => s.replace(/ /g, " ");

describe("roundDiv : arrondi au plus proche, demi en s'éloignant de zéro (comme PostgreSQL)", () => {
  it("arrondit les demis vers le haut pour les positifs, vers le bas pour les négatifs", () => {
    expect(roundDiv(BigInt(5), BigInt(10))).toBe(BigInt(1));
    expect(roundDiv(BigInt(15), BigInt(10))).toBe(BigInt(2));
    expect(roundDiv(BigInt(14), BigInt(10))).toBe(BigInt(1));
    expect(roundDiv(BigInt(-5), BigInt(10))).toBe(BigInt(-1));
    expect(roundDiv(BigInt(-14), BigInt(10))).toBe(BigInt(-1));
  });
});

describe("montants de ligne", () => {
  it("10 × 10 € = 100 € ; coût 10 × 6 € = 60 €", () => {
    expect(lineNetCents(10000, 1000)).toBe(10000);
    expect(lineCostCents(10000, 600)).toBe(6000);
  });

  it("coût inconnu ≠ coût nul", () => {
    expect(lineCostCents(10000, null)).toBeNull();
    expect(lineCostCents(10000, 0)).toBe(0);
  });

  it("applique la remise puis arrondit une seule fois", () => {
    // 3 × 12 € − 10 % = 32,40 €
    expect(lineNetCents(3000, 1200, 1000)).toBe(3240);
    // 0,333 × 1,99 € = 0,66267 € → 0,66 €
    expect(lineNetCents(333, 199)).toBe(66);
    // 1 × 0,05 € − 50 % = 0,025 € → 0,03 € (demi-centime arrondi au-dessus)
    expect(lineNetCents(1000, 5, 5000)).toBe(3);
  });

  it("TVA arrondie au centime", () => {
    expect(vatCents(10000, 2000)).toBe(2000);
    expect(vatCents(1999, 550)).toBe(110); // 109,945 → 110
    expect(vatCents(0, 2000)).toBe(0);
  });

  it("reste exact sur de gros montants", () => {
    expect(lineNetCents(1_000_000_000, 99_999_999)).toBe(99_999_999_000_000);
  });

  it("taux de marge", () => {
    expect(marginRateBp(4000, 10000)).toBe(4000);
    expect(marginRateBp(100, 0)).toBeNull();
  });
});

describe("saisie au clavier français", () => {
  it("lit les montants", () => {
    expect(parseEuros("10")).toBe(1000);
    expect(parseEuros("10,5")).toBe(1050);
    expect(parseEuros("1 234,56 €")).toBe(123456);
    expect(parseEuros("0,1")).toBe(10);
    expect(parseEuros("6.00")).toBe(600);
    expect(parseEuros("")).toBeNull();
    expect(parseEuros("  ")).toBeNull();
    for (const bad of ["-1", "1,234", "abc", "1,2,3", "1e3"]) expect(parseEuros(bad)).toBeUndefined();
  });

  it("lit les quantités (strictement positives, 3 décimales)", () => {
    expect(parseQuantity("10")).toBe(10000);
    expect(parseQuantity("2,5")).toBe(2500);
    expect(parseQuantity("0,001")).toBe(1);
    expect(parseQuantity("0")).toBeUndefined();
    expect(parseQuantity("1,0001")).toBeUndefined();
    expect(parseQuantity("")).toBeNull();
  });

  it("lit les taux", () => {
    expect(parsePercent("20")).toBe(2000);
    expect(parsePercent("5,5")).toBe(550);
    expect(parsePercent("0")).toBe(0);
    expect(parsePercent("100")).toBe(10000);
    expect(parsePercent("101")).toBeUndefined();
  });
});

describe("affichage", () => {
  it("formate en euros sans flottants, avec espaces insécables", () => {
    expect(formatEuros(10000)).toBe(nbsp("100,00 €"));
    expect(formatEuros(123456789)).toBe(nbsp("1 234 567,89 €"));
    expect(formatEuros(5)).toBe(nbsp("0,05 €"));
    expect(formatEuros(-1400)).toBe(nbsp("−14,00 €"));
  });

  it("aller-retour des champs", () => {
    expect(centsToInput(1050)).toBe("10,50");
    expect(centsToInput(null)).toBe("");
    expect(parseEuros(centsToInput(123456) )).toBe(123456);
    expect(quantityToInput(2500)).toBe("2,5");
    expect(parseQuantity(quantityToInput(1234567))).toBe(1234567);
    expect(formatQuantity(10000)).toBe("10");
    expect(formatPercent(550)).toBe(nbsp("5,5 %"));
  });
});
