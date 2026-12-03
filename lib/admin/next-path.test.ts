import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("accepte les pages de l'admin et de la facturation", () => {
    expect(safeNextPath("/admin")).toBe("/admin");
    expect(safeNextPath("/facturation")).toBe("/facturation");
    expect(safeNextPath("/facturation/documents?onglet=devis")).toBe(
      "/facturation/documents?onglet=devis",
    );
    expect(safeNextPath("/admin/produits?q=coca")).toBe(
      "/admin/produits?q=coca",
    );
  });

  it("refuse tout le reste", () => {
    for (const value of [
      undefined,
      "",
      "/",
      "/catalogue",
      "/administration",
      "/facturations",
      "//exemple.com/facturation",
      "/facturation//exemple.com",
      "https://exemple.com/admin",
      "//exemple.com/admin",
      "/admin//exemple.com",
      "/admin\\..\\",
      "/admin/connexion",
    ]) {
      expect(safeNextPath(value)).toBe("/admin");
    }
  });
});
