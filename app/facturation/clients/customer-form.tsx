"use client";

import { useActionState, useState } from "react";
import { FormAlert, SubmitButton, formValues } from "@/components/admin/form-ui";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { idleState, type FormValues } from "@/lib/admin/forms";
import { cn } from "@/lib/cn";
import { saveCustomer } from "./actions";

export function CustomerForm({ id, initial }: { id: string | null; initial: FormValues }) {
  const [state, formAction] = useActionState(saveCustomer.bind(null, id), idleState);
  const v = formValues(state, initial);
  const [kind, setKind] = useState(v.text("kind") || "company");

  return (
    <form action={formAction} className="flex max-w-2xl flex-col gap-5" noValidate>
      <FormAlert state={state} />
      <fieldset className="flex gap-2">
        <legend className="mb-2 text-label">Type de client</legend>
        {(
          [
            ["company", "Professionnel"],
            ["individual", "Particulier"],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className={cn(
              "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-pill px-4 text-label ring-1 ring-line sm:flex-none",
              kind === value && "bg-ink text-on-inverse ring-ink",
            )}
          >
            <input
              type="radio"
              name="kind"
              value={value}
              checked={kind === value}
              onChange={() => setKind(value)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <Input
        label={kind === "company" ? "Raison sociale ou enseigne" : "Nom et prénom"}
        name="name"
        defaultValue={v.text("name")}
        error={v.error("name")}
        required
        autoComplete="off"
      />
      {kind === "company" && (
        <Input label="Contact" name="contact_name" defaultValue={v.text("contact_name")} error={v.error("contact_name")} autoComplete="off" />
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <Input label="Téléphone" name="phone" type="tel" inputMode="tel" defaultValue={v.text("phone")} error={v.error("phone")} autoComplete="off" />
        <Input label="E-mail" name="email" type="email" inputMode="email" defaultValue={v.text("email")} error={v.error("email")} autoComplete="off" />
      </div>
      <Input label="Adresse de facturation" name="address_line" defaultValue={v.text("address_line")} error={v.error("address_line")} autoComplete="off" />
      <div className="grid grid-cols-[7rem_1fr] gap-5">
        <Input label="Code postal" name="postal_code" inputMode="numeric" defaultValue={v.text("postal_code")} error={v.error("postal_code")} autoComplete="off" />
        <Input label="Ville" name="city" defaultValue={v.text("city")} error={v.error("city")} autoComplete="off" />
      </div>
      <Input label="Pays" name="country" defaultValue={v.text("country") || "France"} error={v.error("country")} autoComplete="off" />
      {kind === "company" ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="SIREN"
            name="siren"
            inputMode="numeric"
            defaultValue={v.text("siren")}
            error={v.error("siren")}
            hint="Exigé sur les factures entre professionnels avec la facturation électronique."
            autoComplete="off"
          />
          <Input label="N° de TVA intracommunautaire" name="vat_number" defaultValue={v.text("vat_number")} error={v.error("vat_number")} autoComplete="off" />
        </div>
      ) : (
        <>
          <input type="hidden" name="siren" value="" />
          <input type="hidden" name="vat_number" value="" />
        </>
      )}
      <Textarea label="Notes internes (jamais imprimées)" name="notes" defaultValue={v.text("notes")} error={v.error("notes")} rows={3} />
      <div>
        <SubmitButton>{id ? "Enregistrer" : "Créer le client"}</SubmitButton>
      </div>
    </form>
  );
}
