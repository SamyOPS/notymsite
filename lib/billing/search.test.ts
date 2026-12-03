import { describe, expect, it } from "vitest";
import { matchesTerms, normalizeSearch, searchTerms } from "./search";

describe("recherche de produits", () => {
  const text = normalizeSearch("PEPSI ZERO FR 12 x 50CL 02878");

  it("mots dans n'importe quel ordre, sans accents ni majuscules", () => {
    expect(matchesTerms(text, searchTerms("pepsi 50"))).toBe(true);
    expect(matchesTerms(text, searchTerms("50cl  Pépsi"))).toBe(true);
    expect(matchesTerms(text, searchTerms("02878"))).toBe(true);
    expect(matchesTerms(text, searchTerms("pepsi 33"))).toBe(false);
    expect(matchesTerms(normalizeSearch("Café moulu"), searchTerms("cafe"))).toBe(true);
    expect(matchesTerms(text, searchTerms("   "))).toBe(false);
  });
});
