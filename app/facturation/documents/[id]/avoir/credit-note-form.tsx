"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { computeTotals } from "@/lib/billing/compute";
import {
  centsToInput,
  formatEuros,
  formatPercent,
  formatQuantity,
  parseEuros,
  parseQuantity,
  quantityToInput,
} from "@/lib/billing/money";
import { createCreditNote } from "../../actions";

type SourceLine = {
  id: string;
  designation: string;
  isProduct: boolean;
  quantity_milli: number;
  remaining_milli: number;
  unit_price_cents: number;
  discount_bp: number;
  vat_rate_bp: number;
};

type LineInput = { quantity: string; restock: string; price: string };

const field =
  "h-12 w-full min-w-0 border border-line-strong bg-surface-raised px-3 text-body aria-invalid:border-danger";

/**
 * Avoir partiel ou total. Pour chaque ligne : quantité créditée (montant
 * remboursé au client) et, à part, quantité réellement revenue en stock
 * (retour physique). Un geste commercial sans retour se saisit en montant.
 */
export function CreditNoteForm({
  creditId,
  invoiceId,
  today,
  franchise,
  remainingTtc,
  lines,
}: {
  creditId: string;
  invoiceId: string;
  today: string;
  franchise: boolean;
  remainingTtc: number;
  lines: SourceLine[];
}) {
  const router = useRouter();
  const [inputs, setInputs] = useState<Record<string, LineInput>>(() =>
    Object.fromEntries(
      lines.map((l) => [l.id, { quantity: "", restock: "", price: centsToInput(l.unit_price_cents) }]),
    ),
  );
  const [issueDate, setIssueDate] = useState(today);
  const [gesture, setGesture] = useState({ label: "Geste commercial", amount: "", vat: franchise ? 0 : 2000 });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const parsed = useMemo(() => {
    const problems: string[] = [];
    const result = lines.map((l) => {
      const input = inputs[l.id] ?? { quantity: "", restock: "", price: "" };
      const quantity = input.quantity.trim() === "" ? 0 : parseQuantity(input.quantity);
      const restock = input.restock.trim() === "" ? 0 : parseQuantity(input.restock);
      const price = parseEuros(input.price);
      if (quantity === undefined || quantity === null || quantity > l.remaining_milli) {
        problems.push(`« ${l.designation} » : quantité à créditer invalide (au plus ${formatQuantity(l.remaining_milli)}).`);
      }
      if (restock === undefined || restock === null || (typeof quantity === "number" && restock > quantity)) {
        problems.push(`« ${l.designation} » : le retour en stock ne peut dépasser la quantité créditée.`);
      }
      if (price === undefined || price === null || price > l.unit_price_cents) {
        problems.push(`« ${l.designation} » : prix crédité invalide (au plus ${formatEuros(l.unit_price_cents)}).`);
      }
      return {
        source_line_id: l.id,
        quantity_milli: typeof quantity === "number" ? quantity : 0,
        restock_quantity_milli: typeof restock === "number" ? restock : 0,
        unit_price_cents: typeof price === "number" ? price : 0,
        discount_bp: l.discount_bp,
        vat_rate_bp: l.vat_rate_bp,
      };
    });
    const gestureAmount = gesture.amount.trim() === "" ? 0 : parseEuros(gesture.amount);
    if (gestureAmount === undefined || gestureAmount === null) problems.push("Montant du geste commercial invalide.");
    return { lines: result, gestureAmount: typeof gestureAmount === "number" ? gestureAmount : 0, problems };
  }, [inputs, lines, gesture.amount]);

  const totals = computeTotals([
    ...parsed.lines.map((l) => ({ ...l, unit_cost_cents: null })),
    ...(parsed.gestureAmount > 0
      ? [{ quantity_milli: 1000, unit_price_cents: parsed.gestureAmount, discount_bp: 0, vat_rate_bp: gesture.vat, unit_cost_cents: null }]
      : []),
  ]);

  const setLine = (id: string, patch: Partial<LineInput>) =>
    setInputs((all) => ({ ...all, [id]: { ...(all[id] as LineInput), ...patch } }));

  const creditAll = () =>
    setInputs(
      Object.fromEntries(
        lines.map((l) => [
          l.id,
          {
            quantity: quantityToInput(l.remaining_milli),
            restock: l.isProduct ? quantityToInput(l.remaining_milli) : "",
            price: centsToInput(l.unit_price_cents),
          },
        ]),
      ),
    );

  const submit = () => {
    setError(null);
    if (parsed.problems.length) return setError(parsed.problems[0] ?? null);
    if (totals.totalTtc <= 0) return setError("Indiquez au moins une quantité ou un montant à créditer.");
    if (totals.totalTtc > remainingTtc) {
      return setError(`L'avoir dépasse le montant encore créditable de la facture (${formatEuros(remainingTtc)}).`);
    }
    if (!window.confirm(`Émettre un avoir de ${formatEuros(totals.totalTtc)} TTC ? Il ne pourra plus être modifié.`)) return;
    startTransition(async () => {
      try {
        const result = await createCreditNote({
          id: creditId,
          invoice_id: invoiceId,
          issue_date: issueDate,
          notes,
          lines: parsed.lines
            .filter((l) => l.quantity_milli > 0)
            .map(({ source_line_id, quantity_milli, restock_quantity_milli, unit_price_cents }) => ({
              source_line_id,
              quantity_milli,
              restock_quantity_milli,
              unit_price_cents,
            })),
          gesture:
            parsed.gestureAmount > 0
              ? { label: gesture.label.trim() || "Geste commercial", amount_cents: parsed.gestureAmount, vat_rate_bp: gesture.vat }
              : null,
        });
        if (result.ok) router.replace(`/facturation/documents/${creditId}?ok=avoir`);
        else setError(result.message);
      } catch {
        setError("La connexion a été interrompue. Réessayez : l'avoir ne sera pas émis deux fois.");
      }
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <Button variant="secondary" onClick={creditAll} className="self-start">
        Tout créditer (avoir total)
      </Button>

      <ol className="flex flex-col gap-3">
        {lines.map((l) => {
          const input = inputs[l.id] as LineInput;
          return (
            <li key={l.id} className="flex flex-col gap-3 border border-line p-3 sm:p-4">
              <div>
                <p className="font-semibold">{l.designation}</p>
                <p className="text-caption text-ink-muted">
                  Facturé : {formatQuantity(l.quantity_milli)} × {formatEuros(l.unit_price_cents)} HT
                  {l.discount_bp > 0 && ` − ${formatPercent(l.discount_bp)}`}
                  {l.remaining_milli < l.quantity_milli && ` · reste créditable : ${formatQuantity(l.remaining_milli)}`}
                </p>
              </div>
              <div className="grid grid-cols-3 items-end gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-caption font-semibold text-ink-muted">
                  Qté créditée
                  <input
                    value={input.quantity}
                    onChange={(e) => setLine(l.id, { quantity: e.target.value })}
                    inputMode="decimal"
                    placeholder="0"
                    autoComplete="off"
                    className={field}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-caption font-semibold text-ink-muted">
                  Prix HT (€)
                  <input
                    value={input.price}
                    onChange={(e) => setLine(l.id, { price: e.target.value })}
                    inputMode="decimal"
                    autoComplete="off"
                    className={field}
                  />
                </label>
                {l.isProduct ? (
                  <label className="flex min-w-0 flex-col gap-1 text-caption font-semibold text-ink-muted">
                    Retour en stock
                    <input
                      value={input.restock}
                      onChange={(e) => setLine(l.id, { restock: e.target.value })}
                      inputMode="decimal"
                      placeholder="0"
                      autoComplete="off"
                      className={field}
                    />
                  </label>
                ) : (
                  <p className="self-end pb-3 text-caption text-ink-muted">Pas de stock</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="text-caption text-ink-muted">
        « Retour en stock » : marchandise physiquement rapportée. Laissez 0 pour un simple remboursement
        commercial : le stock et le coût des produits vendus ne changent pas.
      </p>

      <fieldset className="flex flex-col gap-3 border border-line p-3 sm:p-4">
        <legend className="px-1 text-label">Geste commercial (montant, sans retour)</legend>
        <input
          value={gesture.label}
          onChange={(e) => setGesture((g) => ({ ...g, label: e.target.value }))}
          aria-label="Libellé du geste commercial"
          className={field}
        />
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-caption font-semibold text-ink-muted">
            Montant HT (€)
            <input
              value={gesture.amount}
              onChange={(e) => setGesture((g) => ({ ...g, amount: e.target.value }))}
              inputMode="decimal"
              placeholder="0,00"
              autoComplete="off"
              className={field}
            />
          </label>
          {!franchise && (
            <label className="flex flex-col gap-1 text-caption font-semibold text-ink-muted">
              TVA
              <select
                value={gesture.vat}
                onChange={(e) => setGesture((g) => ({ ...g, vat: Number(e.target.value) }))}
                className={field}
              >
                {[2000, 1000, 550, 210, 0].map((r) => (
                  <option key={r} value={r}>
                    {formatPercent(r)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-2 text-label">
          Date de l&apos;avoir
          <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-2 text-label">
          Motif (imprimé, facultatif)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} />
        </label>
      </div>

      <dl className="flex flex-col gap-1 border-t-2 border-ink pt-4 text-body">
        <div className="flex justify-between">
          <dt>Total HT</dt>
          <dd className="tabular-nums">{formatEuros(totals.totalHt)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>TVA</dt>
          <dd className="tabular-nums">{formatEuros(totals.totalVat)}</dd>
        </div>
        <div className="flex justify-between text-body-lg font-bold">
          <dt>Avoir TTC</dt>
          <dd className="tabular-nums">{formatEuros(totals.totalTtc)}</dd>
        </div>
      </dl>

      {error && (
        <p role="alert" className="border-2 border-danger bg-surface-raised p-4 text-body font-semibold text-danger">
          {error}
        </p>
      )}
      <Button size="lg" onClick={submit} disabled={pending}>
        {pending ? "Émission…" : "Émettre l'avoir"}
      </Button>
    </div>
  );
}
