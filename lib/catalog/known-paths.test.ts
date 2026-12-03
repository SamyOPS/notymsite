import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/env", () => ({
  supabaseEnv: () => ({ url: "https://projet.supabase.co", publishableKey: "sb_publishable_test" }),
}));

/** Requêtes envoyées à Supabase (table + paramètres), sans réseau. */
let calls: URL[] = [];
const tables = {
  products: [
    { slug: "red-bull-25-cl-x24", legacy_id: 6, published: true },
    { slug: "nouveau-produit", legacy_id: null, published: true },
  ],
  categories: [{ slug: "sodas-eaux" }],
  articles: [{ slug: "arrivage-novembre", published: true }],
};
/** Produits présents dans la liste complète (le « nouveau » n'y est pas encore). */
let listed = ["red-bull-25-cl-x24"];

function respond(url: URL): Response {
  const table = url.pathname.split("/").pop() as keyof typeof tables;
  const slugFilter = url.searchParams.get("slug");
  let rows: Array<Record<string, unknown>> = tables[table];
  if (table === "products" && !slugFilter) rows = rows.filter((r) => listed.includes(r.slug as string));
  if (slugFilter) rows = rows.filter((r) => `eq.${r.slug}` === slugFilter);
  const select = (url.searchParams.get("select") ?? "").split(",");
  return new Response(JSON.stringify(rows.map((r) => Object.fromEntries(select.map((c) => [c, r[c]])))), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

let checkCatalogPath: (pathname: string) => Promise<unknown>;

beforeEach(async () => {
  calls = [];
  listed = ["red-bull-25-cl-x24"];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    return respond(url);
  });
  // Module neuf à chaque test : caches en mémoire vides.
  vi.resetModules();
  ({ checkCatalogPath } = await import("./known-paths"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const minutes = (n: number) => vi.setSystemTime(Date.now() + n * 60_000);

describe("contrôle des adresses par le proxy", () => {
  it("liste complète gardée 15 minutes", async () => {
    expect(await checkCatalogPath("/produit/red-bull-25-cl-x24")).toEqual({ kind: "ok" });
    expect(calls).toHaveLength(3); // produits, catégories, actualités
    minutes(14);
    expect(await checkCatalogPath("/catalogue/sodas-eaux")).toEqual({ kind: "ok" });
    expect(await checkCatalogPath("/product/6")).toEqual({ kind: "redirect", location: "/produit/red-bull-25-cl-x24" });
    expect(calls).toHaveLength(3);
    minutes(2);
    await checkCatalogPath("/produit/red-bull-25-cl-x24");
    expect(calls).toHaveLength(6);
  });

  it("adresse inconnue : une seule ligne vérifiée, réponse gardée une minute", async () => {
    await checkCatalogPath("/produit/red-bull-25-cl-x24");
    calls = [];
    for (let i = 0; i < 20; i++) {
      expect(await checkCatalogPath("/produit/introuvable")).toEqual({ kind: "not-found" });
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]!.searchParams.get("slug")).toBe("eq.introuvable");
    expect(calls[0]!.searchParams.get("published")).toBe("eq.true");
    expect(calls[0]!.searchParams.get("limit")).toBe("1");
    expect(calls[0]!.searchParams.get("select")).toBe("slug");

    minutes(2);
    await checkCatalogPath("/produit/introuvable");
    expect(calls).toHaveLength(2);
  });

  it("produit créé après le chargement de la liste : aussitôt accessible", async () => {
    await checkCatalogPath("/produit/red-bull-25-cl-x24");
    expect(await checkCatalogPath("/produit/nouveau-produit")).toEqual({ kind: "ok" });
    expect(await checkCatalogPath("/catalogue/inconnue")).toEqual({ kind: "not-found" });
    expect(await checkCatalogPath("/actualites/arrivage-novembre")).toEqual({ kind: "ok" });
  });

  it("ancien identifiant inconnu : aucune requête de plus", async () => {
    await checkCatalogPath("/produit/red-bull-25-cl-x24");
    calls = [];
    expect(await checkCatalogPath("/product/999")).toEqual({ kind: "ok" });
    expect(calls).toHaveLength(0);
  });

  it("base injoignable : la page s'affiche quand même", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ code: "XX000", message: "erreur" }), { status: 500 }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await checkCatalogPath("/produit/red-bull-25-cl-x24")).toEqual({ kind: "ok" });
    error.mockRestore();
  });
});
