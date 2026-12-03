import { z } from "zod";
import { isValidSiret, normalizeSiret } from "@/lib/validation/siret";
import { isIsoDay, todayParis } from "./dates";
import { parseEuros, parsePercent, parseQuantity } from "./money";
import {
  expenseCategoryLabel,
  paymentMethodLabel,
  type ExpenseCategory,
  type PaymentMethod,
} from "./status";

/**
 * Validation côté serveur de toutes les saisies de la facturation. Les
 * montants arrivent en texte (« 12,50 ») et sont convertis en centimes.
 */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `${max.toLocaleString("fr-FR")} caractères maximum.` })
    .default("");

const required = (label: string, max = 200) =>
  z
    .string()
    .trim()
    .min(1, { error: `Indiquez ${label}.` })
    .max(max, { error: `${max} caractères maximum.` });

const euros = (label: string) =>
  z.string().transform((value, ctx) => {
    const cents = parseEuros(value);
    if (cents === undefined) {
      ctx.addIssue({ code: "custom", message: `${label} : montant invalide (ex. 12,50).` });
      return z.NEVER;
    }
    return cents;
  });

const requiredEuros = (label: string) =>
  euros(label).refine((v): v is number => v !== null, {
    error: `Indiquez ${label.toLowerCase()}.`,
  });

const percent = (label: string) =>
  z.string().transform((value, ctx) => {
    const bp = parsePercent(value);
    if (bp === undefined || bp === null) {
      ctx.addIssue({ code: "custom", message: `${label} : taux invalide (ex. 20 ou 5,5).` });
      return z.NEVER;
    }
    return bp;
  });

const pastDay = (label: string) =>
  z
    .string()
    .refine(isIsoDay, { error: `${label} : date invalide.` })
    .refine((day) => day <= todayParis(), {
      error: `${label} : la date ne peut pas être dans le futur.`,
    });

const checkbox = z
  .string()
  .optional()
  .transform((v) => v === "on");

const optionalEmail = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || z.email().safeParse(v).success, {
    error: "Adresse e-mail invalide.",
  })
  .default("");

const siren = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s/g, ""))
  .refine((v) => v === "" || /^\d{9}$/.test(v), {
    error: "Le SIREN compte 9 chiffres.",
  })
  .default("");

const vatNumber = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s/g, "").toUpperCase())
  .refine((v) => v === "" || /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(v), {
    error: "Numéro de TVA invalide (ex. FR12345678901).",
  })
  .default("");

// ---------------------------------------------------------------------------

export const customerSchema = z.object({
  kind: z.enum(["company", "individual"], { error: "Choisissez le type de client." }),
  name: required("le nom"),
  contact_name: text(200),
  email: optionalEmail,
  phone: text(50),
  address_line: text(200),
  postal_code: text(20),
  city: text(100),
  country: text(100).transform((v) => v || "France"),
  siren,
  vat_number: vatNumber,
  notes: text(2000),
});

export type CustomerInput = z.infer<typeof customerSchema>;

export const productSchema = z.object({
  name: required("le nom"),
  reference: text(60),
  unit: text(30),
  // Vide = coût inconnu (distinct d'un coût de 0 €).
  purchase_price_cents: euros("Prix d'achat HT"),
  sale_price_cents: requiredEuros("Prix de vente HT"),
  vat_rate_bp: percent("Taux de TVA"),
  stock_tracked: checkbox,
});

export type ProductInput = z.infer<typeof productSchema>;

export const stockMovementSchema = z
  .object({
    kind: z.enum(["entry", "adjustment"]),
    direction: z.enum(["plus", "minus"]).default("plus"),
    quantity: z.string(),
    moved_on: pastDay("Date"),
    unit_cost_cents: euros("Coût unitaire"),
    note: text(300),
  })
  .transform((value, ctx) => {
    const milli = parseQuantity(value.quantity);
    if (milli === null || milli === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: "Quantité invalide (ex. 12 ou 2,5).",
      });
      return z.NEVER;
    }
    const negative = value.kind === "adjustment" && value.direction === "minus";
    return {
      kind: value.kind,
      quantity_milli: negative ? -milli : milli,
      moved_on: value.moved_on,
      unit_cost_cents: value.kind === "entry" ? value.unit_cost_cents : null,
      note: value.note,
    };
  });

const paymentMethods = Object.keys(paymentMethodLabel) as [PaymentMethod, ...PaymentMethod[]];

export const paymentSchema = z.object({
  id: z.uuid(),
  invoice_id: z.uuid({ error: "Choisissez une facture." }),
  kind: z.enum(["payment", "refund"]).default("payment"),
  paid_on: pastDay("Date du paiement"),
  amount_cents: requiredEuros("Montant").refine((v) => v > 0, {
    error: "Le montant doit être supérieur à 0.",
  }),
  method: z.enum(paymentMethods, { error: "Choisissez le moyen de paiement." }),
  note: text(500),
});

const expenseCategories = Object.keys(expenseCategoryLabel) as [
  ExpenseCategory,
  ...ExpenseCategory[],
];

export const RECEIPT_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,60}\.(?:webp|jpg|png|pdf)$/;

export const expenseSchema = z
  .object({
    id: z.uuid(),
    spent_on: pastDay("Date"),
    category: z.enum(expenseCategories, { error: "Choisissez une catégorie." }),
    label: text(200),
    amount_cents: requiredEuros("Montant payé").refine((v) => v > 0, {
      error: "Le montant doit être supérieur à 0.",
    }),
    vat_cents: euros("TVA récupérable").transform((v) => v ?? 0),
    receipt_path: z
      .string()
      .trim()
      .refine((v) => v === "" || RECEIPT_PATH.test(v), { error: "Justificatif invalide." })
      .transform((v) => v || null),
  })
  .refine((v) => v.vat_cents < v.amount_cents, {
    path: ["vat_cents"],
    error: "La TVA doit être inférieure au montant payé.",
  })
  .refine((v) => v.receipt_path === null || v.receipt_path.startsWith(`${v.id}/`), {
    path: ["receipt_path"],
    error: "Justificatif invalide.",
  });

export const settingsSchema = z
  .object({
    legal_name: text(200),
    trade_name: text(200),
    legal_form: text(100),
    share_capital: text(50),
    address_line: text(200),
    postal_code: text(20),
    city: text(100),
    country: text(100).transform((v) => v || "France"),
    siren,
    siret: z
      .string()
      .trim()
      .transform(normalizeSiret)
      .refine((v) => v === "" || (/^\d{14}$/.test(v) && isValidSiret(v)), {
        error: "SIRET invalide (14 chiffres).",
      })
      .default(""),
    rcs: text(100),
    vat_number: vatNumber,
    email: optionalEmail,
    phone: text(50),
    iban: z
      .string()
      .trim()
      .transform((v) => v.replace(/\s/g, "").toUpperCase())
      .refine((v) => v === "" || /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v), {
        error: "IBAN invalide.",
      })
      .default(""),
    bic: z
      .string()
      .trim()
      .transform((v) => v.replace(/\s/g, "").toUpperCase())
      .refine((v) => v === "" || /^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(v), {
        error: "BIC invalide (8 ou 11 caractères).",
      })
      .default(""),
    vat_regime: z.enum(["normal", "franchise"]),
    vat_on_debits: checkbox,
    operation_category: z.enum(["goods", "services", "mixed"]),
    default_vat_rate_bp: percent("Taux de TVA par défaut"),
    payment_terms_days: z.coerce
      .number({ error: "Nombre de jours invalide." })
      .int({ error: "Nombre de jours invalide." })
      .min(0, { error: "0 à 365 jours." })
      .max(365, { error: "0 à 365 jours." }),
    quote_validity_days: z.coerce
      .number({ error: "Nombre de jours invalide." })
      .int({ error: "Nombre de jours invalide." })
      .min(1, { error: "1 à 365 jours." })
      .max(365, { error: "1 à 365 jours." }),
    payment_terms_text: text(500),
    late_penalty_text: text(500),
    recovery_fee_text: text(300),
    early_payment_text: text(300),
    invoice_footer: text(1000),
  })
  .refine((v) => v.siren === "" || v.siret === "" || v.siret.startsWith(v.siren), {
    path: ["siret"],
    error: "Le SIRET doit commencer par le SIREN.",
  });

// ---------------------------------------------------------------------------
// Brouillons (saisie structurée envoyée par l'éditeur)
// ---------------------------------------------------------------------------

const day = z.string().refine(isIsoDay, { error: "Date invalide." });

export const draftLineSchema = z.object({
  product_id: z.uuid().nullable(),
  designation: z.string().trim().min(1, { error: "Désignation manquante." }).max(500),
  reference: z.string().trim().max(60).default(""),
  unit: z.string().trim().max(30).default(""),
  quantity_milli: z.number().int().min(1).max(1_000_000_000_000),
  unit_price_cents: z.number().int().min(0).max(100_000_000_000),
  discount_bp: z.number().int().min(0).max(10000).default(0),
  vat_rate_bp: z.number().int().min(0).max(10000),
  /** Ligne libre uniquement : coût saisi ; null = inconnu. */
  unit_cost_cents: z.number().int().min(0).max(100_000_000_000).nullable(),
});

export type DraftLine = z.infer<typeof draftLineSchema>;

export const draftSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["invoice", "quote"]),
  customer_id: z.uuid().nullable(),
  source_document_id: z.uuid().nullable().default(null),
  issue_date: day,
  sale_date: day.nullable(),
  due_date: day.nullable(),
  payment_terms_text: z.string().trim().max(500).default(""),
  notes: z.string().trim().max(2000).default(""),
  lines: z.array(draftLineSchema).max(200, { error: "200 lignes maximum." }),
});

export type DraftInput = z.infer<typeof draftSchema>;

export const creditNoteSchema = z.object({
  id: z.uuid(),
  invoice_id: z.uuid(),
  issue_date: day,
  notes: z.string().trim().max(2000).default(""),
  lines: z
    .array(
      z
        .object({
          source_line_id: z.uuid(),
          quantity_milli: z.number().int().min(0).max(1_000_000_000_000),
          restock_quantity_milli: z.number().int().min(0).max(1_000_000_000_000),
          unit_price_cents: z.number().int().min(0).max(100_000_000_000),
        })
        .refine((l) => l.restock_quantity_milli <= l.quantity_milli, {
          error: "Le retour en stock dépasse la quantité créditée.",
        }),
    )
    .max(200),
  gesture: z
    .object({
      label: z.string().trim().min(1).max(500),
      amount_cents: z.number().int().min(1).max(100_000_000_000),
      vat_rate_bp: z.number().int().min(0).max(10000),
    })
    .nullable(),
});

export type CreditNoteInput = z.infer<typeof creditNoteSchema>;

/**
 * Corriger ou annuler une facture émise : avoir total, puis (correction)
 * nouveau brouillon. Identifiants fixés par la page : rejouable sans doublon.
 */
export const cancelInvoiceSchema = z.object({
  invoice_id: z.uuid(),
  credit_id: z.uuid(),
  replacement_id: z.uuid().nullable(),
  restock: z.boolean(),
  reason: z.string().trim().max(300).default(""),
});
