"use client";

import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { formatEuros, formatQuantity, percentToInput } from "@/lib/billing/money";
import { matchesTerms, normalizeSearch, searchTerms } from "@/lib/billing/search";
import { quickCreateProduct, type ProductOption } from "../produits/actions";

/** Ajout de lignes : recherche dans le catalogue, ligne libre ou nouveau produit. */
export function ProductAdder({
  products,
  franchise,
  defaultVatRateBp,
  onAddProduct,
  onAddFreeLine,
  onCreated,
}: {
  products: ProductOption[];
  franchise: boolean;
  defaultVatRateBp: number;
  onAddProduct: (product: ProductOption) => void;
  onAddFreeLine: () => void;
  onCreated: (product: ProductOption) => void;
}) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  // Texte de recherche préparé une fois (plus de 1 600 produits importés).
  const index = useMemo(
    () => products.map((product) => ({ product, text: normalizeSearch(`${product.name} ${product.reference}`) })),
    [products],
  );
  const matches = useMemo(() => {
    const terms = searchTerms(query);
    if (terms.length === 0) return [];
    const found: ProductOption[] = [];
    for (const entry of index) {
      if (!matchesTerms(entry.text, terms)) continue;
      found.push(entry.product);
      if (found.length === 8) break;
    }
    return found;
  }, [index, query]);

  if (creating) {
    return (
      <NewProductForm
        initialName={query}
        franchise={franchise}
        defaultVatRateBp={defaultVatRateBp}
        onCancel={() => setCreating(false)}
        onCreated={(product) => {
          onCreated(product);
          onAddProduct(product);
          setCreating(false);
          setQuery("");
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3 border border-dashed border-line-strong p-4">
      <label htmlFor="produit-recherche" className="text-label">
        Ajouter un produit
      </label>
      <input
        id="produit-recherche"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Nom ou référence…"
        autoComplete="off"
        enterKeyHint="search"
        className="h-12 w-full border border-line-strong bg-surface-raised px-4 text-body placeholder:text-ink-muted focus-visible:border-teal-deep"
      />
      {query.trim() !== "" &&
        (matches.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {matches.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    onAddProduct(p);
                    setQuery("");
                  }}
                  className="flex min-h-12 w-full items-center justify-between gap-3 px-2 py-2 text-left hover:bg-teal-soft"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-semibold">{p.name}</span>
                    <span className="text-caption text-ink-muted">
                      {[
                        p.reference && `Réf. ${p.reference}`,
                        p.stock_milli !== null && `Stock : ${formatQuantity(p.stock_milli)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-body tabular-nums">{formatEuros(p.sale_price_cents)} HT</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body text-ink-muted">Aucun produit trouvé.</p>
        ))}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => setCreating(true)}>
          Nouveau produit
        </Button>
        <Button variant="secondary" onClick={onAddFreeLine}>
          Ligne libre
        </Button>
      </div>
    </div>
  );
}

function NewProductForm({
  initialName,
  franchise,
  defaultVatRateBp,
  onCancel,
  onCreated,
}: {
  initialName: string;
  franchise: boolean;
  defaultVatRateBp: number;
  onCancel: () => void;
  onCreated: (product: ProductOption) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});

  return (
    <form
      className="flex flex-col gap-4 border-2 border-ink p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const data: Record<string, string> = {};
        for (const [key, value] of form.entries()) data[key] = String(value);
        startTransition(async () => {
          const result = await quickCreateProduct(data);
          if (result.ok) onCreated(result.product);
          else {
            setMessage(result.message);
            setErrors(result.errors ?? {});
          }
        });
      }}
    >
      <p className="text-h3">Nouveau produit</p>
      <Input label="Nom" name="name" defaultValue={initialName} required autoComplete="off" error={errors.name} />
      <Input label="Référence (facultatif)" name="reference" autoComplete="off" error={errors.reference} />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Prix d'achat HT (€)"
          name="purchase_price_cents"
          inputMode="decimal"
          autoComplete="off"
          hint="Vide si inconnu"
          error={errors.purchase_price_cents}
        />
        <Input
          label="Prix de vente HT (€)"
          name="sale_price_cents"
          inputMode="decimal"
          required
          autoComplete="off"
          error={errors.sale_price_cents}
        />
      </div>
      {franchise ? (
        <input type="hidden" name="vat_rate_bp" value="0" />
      ) : (
        <Input
          label="TVA (%)"
          name="vat_rate_bp"
          inputMode="decimal"
          defaultValue={percentToInput(defaultVatRateBp)}
          required
          autoComplete="off"
          error={errors.vat_rate_bp}
        />
      )}
      <Checkbox name="stock_tracked">Suivre le stock de ce produit</Checkbox>
      {message && (
        <p role="alert" className="text-body font-semibold text-danger">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Création…" : "Créer et ajouter"}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
