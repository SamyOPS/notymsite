import { formatDate } from "./dates";

/**
 * Coordonnées de l'entreprise (table billing_settings, copiées dans chaque
 * document à l'émission) et du client (copie figée). Rien n'est pré-rempli :
 * les informations légales sont saisies dans les réglages.
 */

export type CompanyInfo = {
  legal_name: string;
  trade_name: string;
  legal_form: string;
  share_capital: string;
  address_line: string;
  postal_code: string;
  city: string;
  country: string;
  siren: string;
  siret: string;
  rcs: string;
  vat_number: string;
  email: string;
  phone: string;
  iban: string;
  bic: string;
  vat_regime: "normal" | "franchise";
  vat_on_debits: boolean;
  operation_category: "goods" | "services" | "mixed";
  payment_terms_text: string;
  late_penalty_text: string;
  recovery_fee_text: string;
  early_payment_text: string;
  invoice_footer: string;
};

export type CustomerInfo = {
  kind: "company" | "individual";
  name: string;
  contact_name: string;
  email: string;
  phone: string;
  address_line: string;
  postal_code: string;
  city: string;
  country: string;
  siren: string;
  vat_number: string;
};

/** Champs indispensables avant d'émettre (contrôlés aussi par la base). */
export function missingCompanyFields(company: CompanyInfo): string[] {
  const missing: string[] = [];
  if (!company.legal_name.trim()) missing.push("dénomination ou nom");
  if (!company.address_line.trim()) missing.push("adresse");
  if (!company.postal_code.trim()) missing.push("code postal");
  if (!company.city.trim()) missing.push("ville");
  if (!company.siren.trim() && !company.siret.trim())
    missing.push("SIREN ou SIRET");
  return missing;
}

/** Recommandations (non bloquantes) selon le profil de l'entreprise. */
export function companyWarnings(company: CompanyInfo): string[] {
  const warnings: string[] = [];
  if (company.vat_regime === "normal" && !company.vat_number.trim()) {
    warnings.push(
      "Numéro de TVA intracommunautaire absent : il est obligatoire sur les factures d'une entreprise assujettie.",
    );
  }
  if (!company.legal_form.trim()) {
    warnings.push(
      "Forme juridique absente (ex. « SAS au capital de… » ou « EI » pour un entrepreneur individuel).",
    );
  }
  return warnings;
}

/** Lignes d'identité de l'entreprise, en tête de document. */
export function companyLines(company: CompanyInfo): string[] {
  const lines: string[] = [];
  if (company.trade_name.trim() && company.trade_name !== company.legal_name) {
    lines.push(company.legal_name);
  }
  const form = [
    company.legal_form.trim(),
    company.share_capital.trim()
      ? `au capital de ${company.share_capital.trim()}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (form) lines.push(form);
  lines.push(company.address_line);
  lines.push(`${company.postal_code} ${company.city}`.trim());
  if (company.country.trim() && company.country.trim() !== "France") {
    lines.push(company.country.trim());
  }
  if (company.siret.trim()) lines.push(`SIRET ${company.siret.trim()}`);
  else if (company.siren.trim()) lines.push(`SIREN ${company.siren.trim()}`);
  if (company.rcs.trim()) lines.push(company.rcs.trim());
  if (company.vat_number.trim()) lines.push(`TVA ${company.vat_number.trim()}`);
  if (company.phone.trim()) lines.push(company.phone.trim());
  if (company.email.trim()) lines.push(company.email.trim());
  return lines.filter((line) => line.trim() !== "");
}

export function customerLines(customer: CustomerInfo): string[] {
  const lines = [customer.name];
  if (customer.contact_name.trim() && customer.kind === "company") {
    lines.push(`À l'attention de ${customer.contact_name.trim()}`);
  }
  if (customer.address_line.trim()) lines.push(customer.address_line.trim());
  const city = `${customer.postal_code} ${customer.city}`.trim();
  if (city) lines.push(city);
  if (customer.country.trim() && customer.country.trim() !== "France") {
    lines.push(customer.country.trim());
  }
  if (customer.siren.trim()) lines.push(`SIREN ${customer.siren.trim()}`);
  if (customer.vat_number.trim()) lines.push(`TVA ${customer.vat_number.trim()}`);
  return lines;
}

const operationLabel = {
  goods: "livraison de biens",
  services: "prestation de services",
  mixed: "livraison de biens et prestation de services",
} as const;

/**
 * Mentions imprimées sous les totaux, selon le type de document, le régime
 * de TVA de l'entreprise et le type de client.
 */
export function legalMentions(input: {
  kind: "invoice" | "quote" | "credit_note";
  company: CompanyInfo;
  customer: CustomerInfo;
  dueDate: string | null;
  paymentTermsText: string;
  source?: { number: string; issueDate: string } | null;
}): string[] {
  const { company, customer, kind } = input;
  const mentions: string[] = [];
  if (kind === "credit_note" && input.source) {
    mentions.push(
      `Avoir relatif à la facture ${input.source.number} du ${formatDate(input.source.issueDate)}.`,
    );
  }
  if (company.vat_regime === "franchise") {
    mentions.push("TVA non applicable, art. 293 B du CGI.");
  }
  if (company.vat_on_debits && company.vat_regime === "normal") {
    mentions.push("Option pour le paiement de la taxe d'après les débits.");
  }
  mentions.push(
    `Nature de l'opération : ${operationLabel[company.operation_category]}.`,
  );
  // L'échéance (ou la validité d'un devis) figure dans l'en-tête du document.
  if (kind === "invoice") {
    if (input.paymentTermsText.trim()) mentions.push(input.paymentTermsText.trim());
    if (company.early_payment_text.trim())
      mentions.push(company.early_payment_text.trim());
    if (company.late_penalty_text.trim())
      mentions.push(company.late_penalty_text.trim());
    if (customer.kind === "company" && company.recovery_fee_text.trim()) {
      mentions.push(company.recovery_fee_text.trim());
    }
  }
  if (kind === "quote" && input.paymentTermsText.trim()) {
    mentions.push(input.paymentTermsText.trim());
  }
  return mentions;
}
