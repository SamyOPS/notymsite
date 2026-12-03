"use client";

import { useActionState, useState } from "react";
import { FormAlert, SubmitButton, formValues } from "@/components/admin/form-ui";
import { Input } from "@/components/ui/input";
import { idleState } from "@/lib/admin/forms";
import { cn } from "@/lib/cn";
import { paymentMethodLabel } from "@/lib/billing/status";
import { recordPayment } from "./actions";

export function PaymentForm({
  paymentId,
  invoiceId,
  kind,
  defaultAmount,
  today,
}: {
  paymentId: string;
  invoiceId: string;
  kind: "payment" | "refund";
  defaultAmount: string;
  today: string;
}) {
  const [state, formAction] = useActionState(recordPayment, idleState);
  const v = formValues(state, { amount_cents: defaultAmount, paid_on: today, method: "virement" });
  const [method, setMethod] = useState(v.text("method") || "virement");

  return (
    <form action={formAction} className="flex max-w-xl flex-col gap-5" noValidate>
      <FormAlert state={state} />
      <input type="hidden" name="id" value={paymentId} />
      <input type="hidden" name="invoice_id" value={invoiceId} />
      <input type="hidden" name="kind" value={kind} />
      <Input
        label={kind === "refund" ? "Montant remboursé (€)" : "Montant reçu (€)"}
        name="amount_cents"
        inputMode="decimal"
        defaultValue={v.text("amount_cents")}
        error={v.error("amount_cents")}
        required
        autoComplete="off"
        className="text-body-lg font-semibold"
      />
      <Input
        label={kind === "refund" ? "Date du remboursement" : "Date du paiement"}
        name="paid_on"
        type="date"
        defaultValue={v.text("paid_on")}
        error={v.error("paid_on")}
        hint="Date réelle de l'encaissement : c'est elle qui compte dans le relevé du mois."
        required
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-label">Moyen de paiement</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {Object.entries(paymentMethodLabel).map(([value, label]) => (
            <label
              key={value}
              className={cn(
                "inline-flex min-h-12 cursor-pointer items-center justify-center rounded-pill px-3 text-label ring-1 ring-line",
                method === value && "bg-ink text-on-inverse ring-ink",
              )}
            >
              <input
                type="radio"
                name="method"
                value={value}
                checked={method === value}
                onChange={() => setMethod(value)}
                className="sr-only"
              />
              {label}
            </label>
          ))}
        </div>
        {v.error("method") && <p className="text-caption font-semibold text-danger">{v.error("method")}</p>}
      </fieldset>
      <Input label="Note (facultatif)" name="note" defaultValue={v.text("note")} error={v.error("note")} autoComplete="off" />
      <div>
        <SubmitButton pendingLabel="Enregistrement…">
          {kind === "refund" ? "Enregistrer le remboursement" : "Enregistrer le paiement"}
        </SubmitButton>
      </div>
    </form>
  );
}
