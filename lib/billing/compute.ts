import { lineCostCents, lineNetCents, marginRateBp, vatCents } from "./money";

/**
 * Totaux d'un document, calculés exactement comme dans la base
 * (private.billing_refresh_totals) : HT par ligne arrondi au centime, TVA
 * arrondie une fois par taux, TTC = HT + TVA.
 */

export type ComputableLine = {
  quantity_milli: number;
  unit_price_cents: number;
  discount_bp: number;
  vat_rate_bp: number;
  /** Coût d'achat unitaire HT ; null = inconnu. */
  unit_cost_cents: number | null;
};

export type VatBreakdownRow = {
  rate_bp: number;
  base_cents: number;
  vat_cents: number;
};

export type DocumentTotals = {
  totalHt: number;
  totalVat: number;
  totalTtc: number;
  vatBreakdown: VatBreakdownRow[];
};

export type MarginSummary = {
  /** Coût des lignes dont le coût est connu. */
  cost: number;
  /** Faux si au moins une ligne a un coût inconnu : marge incomplète. */
  complete: boolean;
  margin: number;
  /** Taux de marge sur le HT, en points de base. */
  rateBp: number | null;
};

export function computeTotals(lines: readonly ComputableLine[]): DocumentTotals {
  const bases = new Map<number, number>();
  let totalHt = 0;
  for (const line of lines) {
    const net = lineNetCents(
      line.quantity_milli,
      line.unit_price_cents,
      line.discount_bp,
    );
    totalHt += net;
    bases.set(line.vat_rate_bp, (bases.get(line.vat_rate_bp) ?? 0) + net);
  }
  const vatBreakdown = [...bases.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rate_bp, base_cents]) => ({
      rate_bp,
      base_cents,
      vat_cents: vatCents(base_cents, rate_bp),
    }));
  const totalVat = vatBreakdown.reduce((sum, row) => sum + row.vat_cents, 0);
  return { totalHt, totalVat, totalTtc: totalHt + totalVat, vatBreakdown };
}

/** Marge privée d'un ensemble de lignes (jamais transmise au client). */
export function computeMargin(lines: readonly ComputableLine[]): MarginSummary {
  let cost = 0;
  let complete = true;
  let sales = 0;
  for (const line of lines) {
    sales += lineNetCents(
      line.quantity_milli,
      line.unit_price_cents,
      line.discount_bp,
    );
    const lineCost = lineCostCents(line.quantity_milli, line.unit_cost_cents);
    if (lineCost === null) complete = false;
    else cost += lineCost;
  }
  const margin = sales - cost;
  return { cost, complete, margin, rateBp: marginRateBp(margin, sales) };
}
