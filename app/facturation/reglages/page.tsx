import type { Metadata } from "next";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { billingMessage } from "@/components/billing/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { companyWarnings, missingCompanyFields } from "@/lib/billing/company";
import { asCompany, getSettings } from "@/lib/billing/data";
import { percentToInput } from "@/lib/billing/money";
import { SettingsForm } from "./settings-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Réglages" };

export default async function SettingsPage({ searchParams }: PageProps<"/facturation/reglages">) {
  await requireAdmin();
  const params = await searchParams;
  const settings = await getSettings();
  const missing = missingCompanyFields(asCompany(settings));
  const warnings = companyWarnings(asCompany(settings));

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Réglages"
        description="Les documents déjà émis gardent les informations de leur date d'émission."
      />
      <SavedNotice message={billingMessage(params.ok)} />
      {missing.length > 0 && (
        <p className="max-w-2xl border-2 border-danger p-4 text-body">
          <strong>À compléter avant d&apos;émettre un document :</strong> {missing.join(", ")}.
        </p>
      )}
      {warnings.length > 0 && (
        <ul className="flex max-w-2xl list-disc flex-col gap-1 bg-wheat-soft p-4 pl-8 text-body text-wheat-ink">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <SettingsForm
        initial={{
          legal_name: settings.legal_name,
          trade_name: settings.trade_name,
          legal_form: settings.legal_form,
          share_capital: settings.share_capital,
          address_line: settings.address_line,
          postal_code: settings.postal_code,
          city: settings.city,
          country: settings.country,
          siren: settings.siren,
          siret: settings.siret,
          rcs: settings.rcs,
          vat_number: settings.vat_number,
          email: settings.email,
          phone: settings.phone,
          iban: settings.iban,
          bic: settings.bic,
          vat_regime: settings.vat_regime,
          vat_on_debits: settings.vat_on_debits ? "on" : "",
          operation_category: settings.operation_category,
          default_vat_rate_bp: percentToInput(settings.default_vat_rate_bp),
          payment_terms_days: String(settings.payment_terms_days),
          quote_validity_days: String(settings.quote_validity_days),
          payment_terms_text: settings.payment_terms_text,
          late_penalty_text: settings.late_penalty_text,
          recovery_fee_text: settings.recovery_fee_text,
          early_payment_text: settings.early_payment_text,
          invoice_footer: settings.invoice_footer,
        }}
      />
      <section className="flex max-w-2xl flex-col gap-2 border-t border-line pt-6 text-body">
        <h2 className="text-h3">Facturation électronique</h2>
        <p className="text-ink-muted">
          Les documents sont enregistrés sous forme structurée (lignes, quantités, taux et montants de TVA, SIREN du
          client, nature des opérations) pour une future transmission. L&apos;envoi via une plateforme agréée (PA) n&apos;est
          pas encore branché : il faudra choisir la plateforme et y raccorder l&apos;application.
        </p>
      </section>
    </div>
  );
}
