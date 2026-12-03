"use client";

import { useActionState, useState } from "react";
import { FormAlert, SubmitButton, formValues } from "@/components/admin/form-ui";
import { Input } from "@/components/ui/input";
import { idleState } from "@/lib/admin/forms";
import { cn } from "@/lib/cn";
import { addStockMovement } from "./actions";

/** Entrée de marchandise ou correction d'inventaire. */
export function StockForm({ productId, today }: { productId: string; today: string }) {
  const [state, formAction] = useActionState(addStockMovement.bind(null, productId), idleState);
  const v = formValues(state, { kind: "entry", direction: "plus", moved_on: today });
  const [kind, setKind] = useState(v.text("kind") || "entry");
  const [direction, setDirection] = useState(v.text("direction") || "plus");

  const pill = (active: boolean) =>
    cn(
      "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-pill px-3 text-label ring-1 ring-line sm:flex-none",
      active && "bg-ink text-on-inverse ring-ink",
    );

  return (
    <form action={formAction} className="flex flex-col gap-4 border border-line p-4" noValidate>
      <FormAlert state={state} />
      <fieldset className="flex gap-2">
        <legend className="mb-2 text-label">Mouvement</legend>
        <label className={pill(kind === "entry")}>
          <input type="radio" name="kind" value="entry" checked={kind === "entry"} onChange={() => setKind("entry")} className="sr-only" />
          Entrée (achat)
        </label>
        <label className={pill(kind === "adjustment")}>
          <input
            type="radio"
            name="kind"
            value="adjustment"
            checked={kind === "adjustment"}
            onChange={() => setKind("adjustment")}
            className="sr-only"
          />
          Correction
        </label>
      </fieldset>
      {kind === "adjustment" && (
        <fieldset className="flex gap-2">
          <legend className="sr-only">Sens de la correction</legend>
          <label className={pill(direction === "plus")}>
            <input type="radio" name="direction" value="plus" checked={direction === "plus"} onChange={() => setDirection("plus")} className="sr-only" />
            Ajouter
          </label>
          <label className={pill(direction === "minus")}>
            <input type="radio" name="direction" value="minus" checked={direction === "minus"} onChange={() => setDirection("minus")} className="sr-only" />
            Retirer (casse, perte…)
          </label>
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Input label="Quantité" name="quantity" inputMode="decimal" defaultValue={v.text("quantity")} error={v.error("quantity")} required autoComplete="off" />
        <Input label="Date" name="moved_on" type="date" defaultValue={v.text("moved_on")} error={v.error("moved_on")} required />
      </div>
      {kind === "entry" && (
        <Input
          label="Coût unitaire HT (€, facultatif)"
          name="unit_cost_cents"
          inputMode="decimal"
          defaultValue={v.text("unit_cost_cents")}
          error={v.error("unit_cost_cents")}
          hint="Pour mémoire. Le coût des ventes reste le prix d'achat du produit au moment de la facture."
          autoComplete="off"
        />
      )}
      <Input label="Note (facultatif)" name="note" defaultValue={v.text("note")} error={v.error("note")} autoComplete="off" />
      <div>
        <SubmitButton>Enregistrer le mouvement</SubmitButton>
      </div>
    </form>
  );
}
