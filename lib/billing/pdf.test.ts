import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { companyWarnings, legalMentions, missingCompanyFields, type CompanyInfo, type CustomerInfo } from "./company";
import { renderDocumentPdf } from "./pdf";
import { toPdfInput } from "./pdf-input";

/** Texte d'un PDF produit par pdf-lib (polices standard, encodage WinAnsi). */
function extractText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString("latin1");
  const parts: string[] = [];
  const streams = raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g);
  for (const [, body = ""] of streams) {
    let content = body;
    try {
      content = inflateSync(Buffer.from(body, "latin1")).toString("latin1");
    } catch {
      // Flux non compressé.
    }
    for (const [, hex = ""] of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      const text = Buffer.from(hex, "hex")
        .toString("latin1")
        .replace(/\x80/g, "€")
        .replace(/\xa0/g, " ");
      parts.push(text);
    }
  }
  return parts.join("\n");
}

const company: CompanyInfo = {
  legal_name: "Entreprise Test",
  trade_name: "",
  legal_form: "SAS",
  share_capital: "1 000 €",
  address_line: "2 rue de l'Exemple",
  postal_code: "75002",
  city: "Paris",
  country: "France",
  siren: "",
  siret: "00000000000000",
  rcs: "RCS Paris 000 000 000",
  vat_number: "FR00000000000",
  email: "contact@example.test",
  phone: "",
  iban: "FR7600000000000000000000000",
  bic: "",
  vat_regime: "normal",
  vat_on_debits: false,
  operation_category: "goods",
  payment_terms_text: "Paiement à 30 jours.",
  late_penalty_text: "Pénalités : trois fois le taux d'intérêt légal.",
  recovery_fee_text: "Indemnité forfaitaire pour frais de recouvrement : 40 €.",
  early_payment_text: "Pas d'escompte.",
  invoice_footer: "",
};

const customer: CustomerInfo = {
  kind: "company",
  name: "Client Test SARL",
  contact_name: "",
  email: "",
  phone: "",
  address_line: "1 rue du Test",
  postal_code: "75001",
  city: "Paris",
  country: "France",
  siren: "000000000",
  vat_number: "",
};

/** Lignes telles que lues en base : elles contiennent les coûts privés. */
const issuedDocument = {
  kind: "invoice",
  status: "issued",
  number: "F-2026-0001",
  issue_date: "2026-01-15",
  sale_date: null,
  due_date: "2026-02-14",
  payment_terms_text: "Paiement à 30 jours.",
  notes: "",
  total_ht_cents: 10000,
  total_vat_cents: 0,
  total_ttc_cents: 10000,
  vat_breakdown: [{ rate_bp: 0, base_cents: 10000, vat_cents: 0 }],
  total_cost_cents: 6000,
  cost_complete: true,
  customer_snapshot: { ...customer, notes: "Note interne confidentielle" },
  company_snapshot: company,
};
const dbLines = [
  {
    designation: "Produit test",
    reference: "PT-1",
    unit: "",
    quantity_milli: 10000,
    unit_price_cents: 1000,
    discount_bp: 0,
    vat_rate_bp: 0,
    line_net_cents: 10000,
    unit_cost_cents: 600,
    line_cost_cents: 6000,
    line_restock_cost_cents: null,
  },
];

describe("PDF client", () => {
  it("scénario de vérification : facture de 100 €, sans prix d'achat ni marge", async () => {
    const input = toPdfInput(issuedDocument, dbLines, { company: null, customer: null });
    // Aucune donnée privée ne passe dans les données du PDF.
    const serialized = JSON.stringify(input);
    expect(serialized).not.toMatch(/cost|marg|confidentielle/i);

    const text = extractText(await renderDocumentPdf(input));
    expect(text).toContain("FACTURE");
    expect(text).toContain("F-2026-0001");
    expect(text).toContain("Client Test SARL");
    expect(text).toContain("Produit test (réf. PT-1)");
    expect(text).toContain("100,00 €");
    expect(text).toContain("15/01/2026");
    expect(text).toContain("Échéance");
    expect(text).toContain("Indemnité forfaitaire");
    // Ni coût unitaire (6 €), ni coût total (60 €), ni marge (40 €).
    expect(text).not.toContain("6,00");
    expect(text).not.toContain("60,00");
    expect(text).not.toContain("40,00");
    expect(text).not.toMatch(/marge|coût|achat/i);
  });

  it("aperçu d'un brouillon : marqué sans valeur, sans numéro", async () => {
    const input = toPdfInput(
      { ...issuedDocument, status: "draft", number: null, company_snapshot: null, customer_snapshot: null },
      dbLines,
      { company, customer },
    );
    expect(input.number).toBeNull();
    const text = extractText(await renderDocumentPdf(input));
    expect(text).toContain("BROUILLON");
    expect(text).toContain("Client Test SARL");
  });

  it("remplace les caractères hors WinAnsi au lieu d'échouer", async () => {
    const input = toPdfInput(
      { ...issuedDocument, notes: "Merci 🙏 − à bientôt" },
      [{ ...dbLines[0]!, designation: "Bœuf haché 1 000 g" }],
      { company: null, customer: null },
    );
    const text = extractText(await renderDocumentPdf(input));
    expect(text).toContain("Bœuf haché 1 000 g".replace("œ", "\x9c"));
    expect(text).toContain("Merci ? - à bientôt");
  });

  it("pagine les longues factures", async () => {
    const lines = Array.from({ length: 80 }, (_, i) => ({ ...dbLines[0]!, designation: `Article ${i + 1}` }));
    const text = extractText(await renderDocumentPdf(toPdfInput(issuedDocument, lines, { company: null, customer: null })));
    expect(text).toContain("Article 80");
    expect(text).toMatch(/Page 1\/[2-9]/);
  });
});

describe("mentions", () => {
  it("franchise de TVA et client particulier", () => {
    const mentions = legalMentions({
      kind: "invoice",
      company: { ...company, vat_regime: "franchise" },
      customer: { ...customer, kind: "individual" },
      dueDate: "2026-02-14",
      paymentTermsText: "",
    });
    expect(mentions).toContain("TVA non applicable, art. 293 B du CGI.");
    expect(mentions.join(" ")).not.toContain("recouvrement");
  });

  it("avoir : référence de la facture", () => {
    const mentions = legalMentions({
      kind: "credit_note",
      company,
      customer,
      dueDate: null,
      paymentTermsText: "",
      source: { number: "F-2026-0001", issueDate: "2026-01-15" },
    });
    expect(mentions[0]).toBe("Avoir relatif à la facture F-2026-0001 du 15/01/2026.");
  });

  it("réglages incomplets : rien n'est inventé", () => {
    const empty = { ...company, legal_name: "", address_line: "", siren: "", siret: "", vat_number: "", legal_form: "" };
    expect(missingCompanyFields(empty)).toEqual(["dénomination ou nom", "adresse", "SIREN ou SIRET"]);
    expect(companyWarnings(empty)).toHaveLength(2);
  });
});
