import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { CardLink, CardList, SearchBox, billingMessage } from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { cn } from "@/lib/cn";
import { searchProducts } from "@/lib/billing/data";
import { formatEuros, formatQuantity } from "@/lib/billing/money";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Produits et stock" };

/** Produits affichés au plus : au-delà, la recherche affine la liste. */
const SHOWN = 60;

export default async function ProductsPage({ searchParams }: PageProps<"/facturation/produits">) {
  await requireAdmin();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const archived = params.archives === "1";
  const { products, total } = await searchProducts(q, { archived, limit: SHOWN });

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Produits et stock"
        actions={<ButtonLink href="/facturation/produits/nouveau">Nouveau produit</ButtonLink>}
      />
      <SavedNotice
        message={params.ok === "archive" ? "Produit déjà vendu : il est archivé (masqué de la saisie)." : billingMessage(params.ok)}
      />
      <SearchBox
        action="/facturation/produits"
        defaultValue={q}
        placeholder="Nom ou référence…"
        hidden={archived ? { archives: "1" } : {}}
      />
      <p className="text-body text-ink-muted">
        {total} produit{total > 1 ? "s" : ""}
        {archived ? " archivé(s)" : ""}
        {total > products.length && ` · ${products.length} affichés, précisez la recherche`}
        {" · "}
        <Link href={archived ? "/facturation/produits" : "/facturation/produits?archives=1"} className="underline underline-offset-4">
          {archived ? "voir les produits actifs" : "voir les archives"}
        </Link>
      </p>
      {products.length > 0 ? (
        <CardList>
          {products.map((p) => (
            <CardLink
              key={p.id}
              href={`/facturation/produits/${p.id}`}
              title={p.name}
              meta={[
                p.reference && `Réf. ${p.reference}`,
                p.purchase_price_cents === null ? "Coût d'achat inconnu" : `Achat ${formatEuros(p.purchase_price_cents)} HT`,
              ]
                .filter(Boolean)
                .join(" · ")}
              badges={
                p.stock_milli !== null && (
                  <span
                    className={cn(
                      "inline-flex px-2 py-0.5 text-caption font-semibold",
                      p.stock_milli <= 0
                        ? "bg-surface-raised text-danger ring-1 ring-danger ring-inset"
                        : "bg-teal-soft text-success",
                    )}
                  >
                    Stock : {formatQuantity(p.stock_milli)}
                  </span>
                )
              }
              aside={<span className="tabular-nums">{formatEuros(p.sale_price_cents)} HT</span>}
            />
          ))}
        </CardList>
      ) : (
        <p className="py-8 text-body text-ink-muted">{q ? "Aucun produit trouvé." : "Aucun produit."}</p>
      )}
    </div>
  );
}
