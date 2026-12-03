import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteForm } from "@/components/admin/form-ui";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { CardList, Section, billingMessage } from "@/components/billing/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { cn } from "@/lib/cn";
import { getProduct, getSettings } from "@/lib/billing/data";
import { formatDate, todayParis } from "@/lib/billing/dates";
import { centsToInput, formatEuros, formatQuantity, percentToInput } from "@/lib/billing/money";
import { stockMovementLabel } from "@/lib/billing/status";
import { deleteProduct, restoreProduct } from "../actions";
import { ProductForm } from "../product-form";
import { StockForm } from "../stock-form";
import { RestoreForm } from "./restore-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Produit" };

export default async function ProductPage({ params, searchParams }: PageProps<"/facturation/produits/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const query = await searchParams;
  const [data, settings] = await Promise.all([getProduct(id), getSettings()]);
  if (!data) notFound();
  const { product, stockMilli, movements } = data;

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <AdminPageHeader
        title={product.name}
        back={{ href: "/facturation/produits", label: "Produits" }}
        description={product.archived ? "Produit archivé : il n'est plus proposé à la saisie." : undefined}
      />
      <SavedNotice message={billingMessage(query.ok)} />

      {product.stock_tracked && (
        <p className="border border-line p-4 text-body">
          Stock actuel :{" "}
          <strong className={cn("font-display text-h3", stockMilli <= 0 && "text-danger")}>
            {formatQuantity(stockMilli)}
            {product.unit && ` ${product.unit}`}
          </strong>
        </p>
      )}

      <ProductForm
        id={id}
        franchise={settings.vat_regime === "franchise"}
        initial={{
          name: product.name,
          reference: product.reference,
          unit: product.unit,
          purchase_price_cents: centsToInput(product.purchase_price_cents),
          sale_price_cents: centsToInput(product.sale_price_cents),
          vat_rate_bp: percentToInput(product.vat_rate_bp),
          stock_tracked: product.stock_tracked ? "on" : "",
        }}
      />

      {product.stock_tracked && (
        <Section title="Stock" className="scroll-mt-24">
          <div id="stock" />
          <StockForm productId={id} today={todayParis()} />
          {movements.length > 0 ? (
            <CardList>
              {movements.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {stockMovementLabel[m.kind as keyof typeof stockMovementLabel] ?? m.kind} · {formatDate(m.moved_on)}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {m.document?.number && (
                        <Link href={`/facturation/documents/${m.document.id}`} className="underline underline-offset-4">
                          {m.document.number}
                        </Link>
                      )}
                      {m.unit_cost_cents !== null && ` Coût ${formatEuros(m.unit_cost_cents)} HT`}
                      {m.note && ` ${m.note}`}
                    </p>
                  </div>
                  <span className={cn("font-semibold tabular-nums", m.quantity_milli < 0 ? "text-danger" : "text-success")}>
                    {m.quantity_milli > 0 ? "+" : "−"}
                    {formatQuantity(Math.abs(m.quantity_milli))}
                  </span>
                </li>
              ))}
            </CardList>
          ) : (
            <p className="text-body text-ink-muted">Aucun mouvement. Enregistrez une entrée pour indiquer le stock de départ.</p>
          )}
        </Section>
      )}

      {product.archived ? (
        <RestoreForm action={restoreProduct.bind(null, id)} />
      ) : (
        <DeleteForm
          action={deleteProduct.bind(null, id)}
          confirmMessage="Supprimer ce produit ? S'il a déjà été vendu ou a du stock, il sera seulement archivé."
          label="Supprimer ou archiver"
        />
      )}
    </div>
  );
}
