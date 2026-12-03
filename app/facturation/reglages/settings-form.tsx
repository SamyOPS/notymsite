"use client";

import { useActionState, useState } from "react";
import { FormAlert, SubmitButton, formValues } from "@/components/admin/form-ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { idleState, type FormValues } from "@/lib/admin/forms";
import { saveSettings } from "./actions";

function Group({ title, children, description }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-5 border-t border-line pt-6">
      <legend className="text-h3">{title}</legend>
      {description && <p className="-mt-2 text-caption text-ink-muted">{description}</p>}
      {children}
    </fieldset>
  );
}

export function SettingsForm({ initial }: { initial: FormValues }) {
  const [state, formAction] = useActionState(saveSettings, idleState);
  const v = formValues(state, initial);
  const [regime, setRegime] = useState(v.text("vat_regime") || "normal");
  const field = (name: string) => ({ name, defaultValue: v.text(name), error: v.error(name), autoComplete: "off" });

  return (
    <form action={formAction} className="flex max-w-2xl flex-col gap-8" noValidate>
      <FormAlert state={state} />

      <Group title="Entreprise" description="Imprimé en tête de chaque devis, facture et avoir.">
        <Input label="Dénomination sociale ou nom de l'entrepreneur" required {...field("legal_name")} />
        <Input label="Nom commercial (facultatif)" {...field("trade_name")} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="Forme juridique" hint="Ex. : SAS, SARL, EI (entrepreneur individuel)…" {...field("legal_form")} />
          <Input label="Capital social (sociétés)" hint="Ex. : 1 000 €" {...field("share_capital")} />
        </div>
        <Input label="Adresse" required {...field("address_line")} />
        <div className="grid grid-cols-[7rem_1fr] gap-5">
          <Input label="Code postal" inputMode="numeric" required {...field("postal_code")} />
          <Input label="Ville" required {...field("city")} />
        </div>
        <Input label="Pays" {...field("country")} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="SIREN" inputMode="numeric" {...field("siren")} />
          <Input label="SIRET" inputMode="numeric" hint="SIREN ou SIRET obligatoire." {...field("siret")} />
        </div>
        <Input label="Immatriculation (RCS ou RM)" hint="Ex. : RCS Paris 123 456 789" {...field("rcs")} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="E-mail" type="email" inputMode="email" {...field("email")} />
          <Input label="Téléphone" type="tel" inputMode="tel" {...field("phone")} />
        </div>
      </Group>

      <Group title="TVA">
        <Select
          label="Régime"
          name="vat_regime"
          value={regime}
          onChange={(e) => setRegime(e.target.value)}
          error={v.error("vat_regime")}
        >
          <option value="normal">Assujetti à la TVA</option>
          <option value="franchise">Franchise en base (TVA non applicable, art. 293 B du CGI)</option>
        </Select>
        {regime === "normal" ? (
          <>
            <Input label="N° de TVA intracommunautaire" {...field("vat_number")} />
            <Input label="Taux de TVA par défaut (%)" inputMode="decimal" {...field("default_vat_rate_bp")} />
            <Checkbox name="vat_on_debits" defaultChecked={v.checked("vat_on_debits")}>
              Option pour le paiement de la TVA d&apos;après les débits
            </Checkbox>
          </>
        ) : (
          <>
            <input type="hidden" name="vat_number" value={v.text("vat_number")} />
            <input type="hidden" name="default_vat_rate_bp" value="0" />
          </>
        )}
        <Select label="Nature des opérations" {...field("operation_category")}>
          <option value="goods">Livraison de biens</option>
          <option value="services">Prestation de services</option>
          <option value="mixed">Biens et services</option>
        </Select>
      </Group>

      <Group title="Paiement">
        <div className="grid grid-cols-2 gap-5">
          <Input label="Délai de paiement (jours)" inputMode="numeric" {...field("payment_terms_days")} />
          <Input label="Validité des devis (jours)" inputMode="numeric" {...field("quote_validity_days")} />
        </div>
        <Textarea label="Conditions de paiement" hint="Ex. : Paiement à 30 jours par virement." rows={2} {...field("payment_terms_text")} />
        <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
          <Input label="IBAN (imprimé sur les factures)" {...field("iban")} />
          <Input label="BIC" {...field("bic")} />
        </div>
      </Group>

      <Group title="Mentions" description="Textes usuels pré-remplis : vérifiez-les avec votre comptable.">
        <Textarea label="Pénalités de retard" rows={2} {...field("late_penalty_text")} />
        <Textarea label="Indemnité de recouvrement (clients professionnels)" rows={2} {...field("recovery_fee_text")} />
        <Textarea label="Escompte" rows={2} {...field("early_payment_text")} />
        <Textarea label="Pied de page (facultatif)" rows={2} {...field("invoice_footer")} />
      </Group>

      <div>
        <SubmitButton>Enregistrer les réglages</SubmitButton>
      </div>
    </form>
  );
}
