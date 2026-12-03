import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/** Requêtes envoyées à Supabase, et réponses à renvoyer (sans réseau). */
const calls: URL[] = [];
let respond: (url: URL, call: number) => Response;

vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () =>
    createClient("https://projet.supabase.co", "sb_publishable_test", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input: RequestInfo | URL) => {
          const url = new URL(input instanceof Request ? input.url : String(input));
          calls.push(url);
          return respond(url, calls.length);
        },
      },
    }),
}));

const { fetchCatalog, fetchProductBySlug, fetchProductsByIds, fetchRelatedProducts, fetchTaxonomy } =
  await import("./source");

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const categories = [
  { id: "c-univers", slug: "boissons", name: "Boissons", description: "", parent_id: null, sort: 1 },
  { id: "c-sodas", slug: "sodas-eaux", name: "Sodas & Eaux", description: "", parent_id: "c-univers", sort: 2 },
];
const brands = [{ id: "b-1", slug: "coca-cola", name: "Coca-Cola", logo_url: null }];

const row = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  slug: `produit-${n}`,
  sku: null,
  name: `Produit ${n}`,
  brand_id: n % 2 ? "b-1" : null,
  category_id: "c-sodas",
  volume: "33 cl",
  units_per_pack: 24,
  pack_label: "Pack de 24",
  description: null,
  images: [],
  is_best_seller: false,
  is_new: false,
  is_promo: false,
  in_stock: true,
  featured: false,
  popularity: 0,
  price_from_ht_cents: null,
  legacy_id: null,
  created_at: "2026-11-20T00:00:00Z",
});

function taxonomyOr(url: URL, products: () => Response): Response {
  if (url.pathname.endsWith("/categories")) return json(categories);
  if (url.pathname.endsWith("/brands")) return json(brands);
  return products();
}

beforeEach(() => {
  calls.length = 0;
});

describe("lectures du catalogue", () => {
  it("catalogue complet : pages de 500, colonnes utiles, ordre total, produits publiés", async () => {
    const rows = Array.from({ length: 503 }, (_, i) => row(i + 1));
    respond = (url) =>
      taxonomyOr(url, () => {
        const offset = Number(url.searchParams.get("offset") ?? 0);
        return json(rows.slice(offset, offset + Number(url.searchParams.get("limit"))));
      });

    const catalog = await fetchCatalog();
    expect(catalog.products).toHaveLength(503);
    expect(catalog.products[0]).toMatchObject({
      slug: "produit-1",
      categorySlug: "sodas-eaux",
      brandSlug: "coca-cola",
    });
    expect(catalog.products[1]?.brandSlug).toBeNull();
    expect(catalog.categories[1]?.parentSlug).toBe("boissons");

    const pages = calls.filter((u) => u.pathname.endsWith("/products"));
    expect(pages.map((u) => [u.searchParams.get("offset"), u.searchParams.get("limit")])).toEqual([
      ["0", "500"],
      ["500", "500"],
    ]);
    const first = pages[0]!;
    expect(first.searchParams.get("published")).toBe("eq.true");
    expect(first.searchParams.get("order")).toBe("popularity.desc,created_at.asc,name.asc,id.asc");
    const columns = first.searchParams.get("select")!.split(",");
    expect(columns).toContain("description");
    expect(columns).not.toContain("published");
    expect(columns).not.toContain("updated_at");
    expect(columns).not.toContain("*");
  });

  it("fiche produit : une seule ligne, filtrée par slug", async () => {
    // maybeSingle() en GET : PostgREST renvoie un tableau, supabase-js en extrait la ligne.
    respond = (url) => taxonomyOr(url, () => json([row(7)]));
    const taxonomy = await fetchTaxonomy();
    const product = await fetchProductBySlug("produit-7", taxonomy);
    expect(product).toMatchObject({ id: row(7).id, categorySlug: "sodas-eaux", brandSlug: "coca-cola" });

    const query = calls.find((u) => u.pathname.endsWith("/products"))!;
    expect(query.searchParams.get("slug")).toBe("eq.produit-7");
    expect(query.searchParams.get("published")).toBe("eq.true");
  });

  it("fiche produit inconnue : null", async () => {
    respond = (url) => taxonomyOr(url, () => json([]));
    const taxonomy = await fetchTaxonomy();
    expect(await fetchProductBySlug("inconnu", taxonomy)).toBeNull();
  });

  it("produits voisins : même catégorie, sans le produit lui-même, nombre limité", async () => {
    respond = (url) => taxonomyOr(url, () => json([row(2), row(3)]));
    const taxonomy = await fetchTaxonomy();
    const related = await fetchRelatedProducts({ id: row(1).id, categorySlug: "sodas-eaux" }, 4, taxonomy);
    expect(related.map((p) => p.slug)).toEqual(["produit-2", "produit-3"]);

    const query = calls.find((u) => u.pathname.endsWith("/products"))!;
    expect(query.searchParams.get("category_id")).toBe("eq.c-sodas");
    expect(query.searchParams.get("id")).toBe(`neq.${row(1).id}`);
    expect(query.searchParams.get("limit")).toBe("4");
    expect(query.searchParams.get("order")).toBe("popularity.desc,created_at.asc,name.asc,id.asc");
  });

  it("devis : seuls les identifiants valides sont demandés, sans appel s'il n'en reste aucun", async () => {
    respond = (url) => taxonomyOr(url, () => json([row(1)]));
    const taxonomy = await fetchTaxonomy();
    calls.length = 0;
    expect(await fetchProductsByIds(["pas-un-uuid"], taxonomy)).toEqual([]);
    expect(calls).toHaveLength(0);

    const products = await fetchProductsByIds([row(1).id, row(1).id, "x"], taxonomy);
    expect(products.map((p) => p.id)).toEqual([row(1).id]);
    expect(calls[0]!.searchParams.get("id")).toBe(`in.(${row(1).id})`);
  });

  it("réponse tronquée : un nouvel essai, puis échec franc", async () => {
    // Les erreurs réseau et les 503 sont refaites par supabase-js lui-même (avec attente).
    respond = (url, call) =>
      call === 1
        ? new Response('[{"id":"c-univ', { status: 200, headers: { "content-type": "application/json" } })
        : taxonomyOr(url, () => json([]));
    const taxonomy = await fetchTaxonomy();
    expect(taxonomy.categories).toHaveLength(2);
    expect(taxonomy.brands).toHaveLength(1);
    expect(calls).toHaveLength(3);

    respond = () =>
      new Response(JSON.stringify({ code: "XX000", message: "erreur" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    calls.length = 0;
    await expect(fetchTaxonomy()).rejects.toMatchObject({ code: "XX000" });
    // Deux tables, deux essais chacune.
    expect(calls).toHaveLength(4);
  });
});
