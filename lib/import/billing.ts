import { csvAmount, toCsv } from "../billing/csv";
import { parseCsv } from "./erp";

/**
 * Export produits du logiciel de gestion (CSV) → produits de la facturation
 * (table privée billing_products). Contrairement à l'import du site, le prix
 * de revient est lu : il devient le prix d'achat, jamais exposé au public.
 *
 * Choix validés avec Nacim :
 * - libellé de l'ERP comme nom ;
 * - TVA selon la famille (modifiable ensuite produit par produit) ;
 * - sans prix de vente : importé à 0 €, prix à saisir sur la facture ;
 * - prix de revient à 0 : coût inconnu (marge signalée incomplète), pas nul ;
 * - référence en double (paliers de prix) : un seul produit, au prix le plus
 *   haut, pour ne jamais proposer par défaut un prix sous le coût.
 */

export type ErpBillingRow = {
  reference: string;
  label: string;
  family: string;
  /** Prix de vente HT en centimes ; null si absent ou nul. */
  salePriceCents: number | null;
  /** Prix de revient HT en centimes ; null si absent ou nul. */
  costCents: number | null;
};

export type BillingImportProduct = {
  reference: string;
  name: string;
  family: string;
  sale_price_cents: number;
  purchase_price_cents: number | null;
  vat_rate_bp: number;
  /** Autres prix de vente de l'export pour la même référence. */
  otherPrices: number[];
};

export type BillingImportPlan = {
  products: BillingImportProduct[];
  skipped: Array<{ reference: string; label: string; reason: string }>;
  duplicates: string[];
};

const HEADERS = {
  reference: "Référence",
  label: "Description",
  family: "Famille du produit",
  price: "Standard Prix U. (HT)",
  cost: "Prix de Revient",
} as const;

/**
 * Montant décimal de l'export (« 10.115 », « 4,2 ») en centimes, arrondi au
 * centime le plus proche (demi-centime vers le haut), sans passer par un
 * nombre à virgule flottante. null si vide, invalide ou nul.
 */
export function decimalToCents(value: string): number | null {
  const match = /^\s*(\d+)(?:[.,](\d*))?\s*$/.exec(value);
  if (!match) return null;
  const units = match[1] ?? "0";
  const decimals = (match[2] ?? "").padEnd(3, "0");
  let cents = Number(units) * 100 + Number(decimals.slice(0, 2));
  if (Number(decimals[2]) >= 5) cents += 1;
  return cents > 0 ? cents : null;
}

export function readErpBillingRows(text: string): ErpBillingRow[] {
  const [header, ...lines] = parseCsv(text);
  if (!header) throw new Error("Fichier vide.");
  const index = (name: string) => {
    const i = header.findIndex((h) => h.trim() === name);
    if (i === -1) throw new Error(`Colonne « ${name} » introuvable.`);
    return i;
  };
  const col = {
    reference: index(HEADERS.reference),
    label: index(HEADERS.label),
    family: index(HEADERS.family),
    price: index(HEADERS.price),
    cost: index(HEADERS.cost),
  };
  return lines.map((cells) => ({
    reference: (cells[col.reference] ?? "").trim(),
    label: (cells[col.label] ?? "").replace(/\s+/g, " ").trim(),
    family: (cells[col.family] ?? "").replace(/\s+/g, " ").trim(),
    salePriceCents: decimalToCents(cells[col.price] ?? ""),
    costCents: decimalToCents(cells[col.cost] ?? ""),
  }));
}

/** Taux de TVA (points de base) selon la famille principale de l'ERP. */
const VAT_BY_FAMILY: Record<string, number> = {
  ALIMENTAIRE: 550,
  BOISSONS: 550,
  SURGELES: 550,
  EXOTIQUE: 550,
  "LEGUMES FRAIS": 550,
  ALCOOL: 2000,
  BONBON: 2000,
  HYGIENES: 2000,
  EMBALLAGE: 2000,
  ANIMAUX: 2000,
  DIVERS: 2000,
};

/** « Alcool / Vin » → ALCOOL ; null si la famille n'a pas de taux défini. */
export function vatForFamily(family: string): number | null {
  const main = (family.split("/")[0] ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toUpperCase();
  return VAT_BY_FAMILY[main] ?? null;
}

export function buildBillingImport(rows: ErpBillingRow[]): BillingImportPlan {
  const skipped: BillingImportPlan["skipped"] = [];
  const byRef = new Map<string, ErpBillingRow[]>();
  for (const row of rows) {
    if (!row.reference) {
      skipped.push({ reference: "", label: row.label, reason: "référence vide" });
      continue;
    }
    const key = row.reference.toLowerCase();
    byRef.set(key, [...(byRef.get(key) ?? []), row]);
  }

  const products: BillingImportProduct[] = [];
  const duplicates: string[] = [];
  for (const group of byRef.values()) {
    const first = group[0]!;
    if (group.length > 1) duplicates.push(first.reference);
    const name = first.label.slice(0, 200).trim();
    if (!name) {
      skipped.push({ reference: first.reference, label: "", reason: "libellé vide" });
      continue;
    }
    if (first.reference.length > 60) {
      skipped.push({ reference: first.reference, label: name, reason: "référence trop longue" });
      continue;
    }
    const vat = vatForFamily(first.family);
    if (vat === null) {
      skipped.push({
        reference: first.reference,
        label: name,
        reason: `famille « ${first.family} » sans taux de TVA défini`,
      });
      continue;
    }
    const prices = [...new Set(group.flatMap((r) => (r.salePriceCents === null ? [] : [r.salePriceCents])))].sort(
      (a, b) => b - a,
    );
    const costs = group.flatMap((r) => (r.costCents === null ? [] : [r.costCents]));
    products.push({
      reference: first.reference,
      name,
      family: first.family,
      sale_price_cents: prices[0] ?? 0,
      // Coût identique sur les lignes en double ; sinon le plus élevé (prudent pour la marge).
      purchase_price_cents: costs.length ? Math.max(...costs) : null,
      vat_rate_bp: vat,
      otherPrices: prices.slice(1),
    });
  }
  return { products, skipped, duplicates };
}

/** Fichier de contrôle (Excel) : ce qui sera importé, et ce qui est à vérifier. */
export function billingReviewCsv(plan: BillingImportPlan): string {
  const rows: Array<Array<string | number>> = [
    ["Référence", "Nom", "Famille", "TVA", "Prix de vente HT", "Prix d'achat HT", "À vérifier"],
  ];
  for (const p of plan.products) {
    const notes = [
      p.sale_price_cents === 0 ? "prix de vente à saisir" : "",
      p.purchase_price_cents === null ? "prix d'achat inconnu" : "",
      p.otherPrices.length ? `autres prix dans l'export : ${p.otherPrices.map(csvAmount).join(" / ")}` : "",
      p.purchase_price_cents !== null && p.sale_price_cents > 0 && p.sale_price_cents < p.purchase_price_cents
        ? "prix de vente sous le prix d'achat"
        : "",
    ].filter(Boolean);
    rows.push([
      p.reference,
      p.name,
      p.family,
      `${(p.vat_rate_bp / 100).toString().replace(".", ",")} %`,
      csvAmount(p.sale_price_cents),
      csvAmount(p.purchase_price_cents),
      notes.join(" ; "),
    ]);
  }
  for (const s of plan.skipped) {
    rows.push([s.reference, s.label, "", "", "", "", `non importé : ${s.reason}`]);
  }
  return toCsv(rows);
}
