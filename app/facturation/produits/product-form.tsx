"use client";

import { useActionState } from "react";
import { FormAlert, SubmitButton, formValues } from "@/components/admin/form-ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleState, type FormValues } from "@/lib/admin/forms";
import { saveProduct } from "./actions";

export function ProductForm({
  id,
  initial,
  franchise,
}: {
  id: string | null;
  initial: FormValues;
  franchise: boolean;
}) {
  const [state, formAction] = useActionState(saveProduct.bind(null, id), idleState);
  const v = formValues(state, initial);

  return (
    <form action={formAction} className="flex max-w-2xl flex-col gap-5" noValidate>
      <FormAlert state={state} />
      <Input label="Nom" name="name" defaultValue={v.text("name")} error={v.error("name")} required autoComplete="off" />
      <div className="grid gap-5 sm:grid-cols-2">
        <Input
          label="Référence (facultatif)"
          name="reference"
          defaultValue={v.text("reference")}
          error={v.error("reference")}
          autoComplete="off"
        />
        <Input
          label="Unité (facultatif)"
          name="unit"
          defaultValue={v.text("unit")}
          error={v.error("unit")}
          hint="Ex. : carton, kg, pièce. Imprimée après la quantité."
          autoComplete="off"
        />
      </div>
      <div className="grid grid-cols-2 gap-5">
        <Input
          label="Prix d'achat HT (€)"
          name="purchase_price_cents"
          inputMode="decimal"
          defaultValue={v.text("purchase_price_cents")}
          error={v.error("purchase_price_cents")}
          hint="Privé. Vide = coût inconnu (marge signalée incomplète) ; 0 = coût nul."
          autoComplete="off"
        />
        <Input
          label="Prix de vente HT (€)"
          name="sale_price_cents"
          inputMode="decimal"
          defaultValue={v.text("sale_price_cents")}
          error={v.error("sale_price_cents")}
          required
          autoComplete="off"
        />
      </div>
      {franchise ? (
        <>
          <input type="hidden" name="vat_rate_bp" value="0" />
          <p className="text-caption text-ink-muted">Franchise de TVA (réglages) : TVA à 0 %.</p>
        </>
      ) : (
        <Select
          label="Taux de TVA"
          name="vat_rate_bp"
          defaultValue={v.text("vat_rate_bp") || "20"}
          error={v.error("vat_rate_bp")}
        >
          {[
            ["20", "20 % (taux normal)"],
            ["10", "10 %"],
            ["5,5", "5,5 % (alimentation…)"],
            ["2,1", "2,1 %"],
            ["0", "0 %"],
          ].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      )}
      <Checkbox name="stock_tracked" defaultChecked={v.checked("stock_tracked")}>
        Suivre le stock (entrées, ventes et retours)
      </Checkbox>
      <p className="-mt-3 text-caption text-ink-muted">
        Les prix modifiés ici ne changent jamais les factures déjà émises : chaque vente garde son prix et son coût.
      </p>
      <div>
        <SubmitButton>{id ? "Enregistrer" : "Créer le produit"}</SubmitButton>
      </div>
    </form>
  );
}
