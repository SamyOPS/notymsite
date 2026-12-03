/**
 * Avoir total d'une facture émise (annulation ou correction) : tout ce qui
 * n'a pas encore été crédité, au prix facturé ; marchandise remise en stock
 * si demandé (lignes de produits seulement).
 */

export type InvoiceLineForCredit = {
  id: string;
  product_id: string | null;
  quantity_milli: number;
  unit_price_cents: number;
};

export type FullCreditLine = {
  source_line_id: string;
  quantity_milli: number;
  restock_quantity_milli: number;
  unit_price_cents: number;
};

export function remainingCreditLines(
  lines: readonly InvoiceLineForCredit[],
  credited: ReadonlyMap<string, number>,
  restock: boolean,
): FullCreditLine[] {
  return lines.flatMap((line) => {
    const remaining = line.quantity_milli - (credited.get(line.id) ?? 0);
    if (remaining <= 0) return [];
    return [
      {
        source_line_id: line.id,
        quantity_milli: remaining,
        restock_quantity_milli: restock && line.product_id ? remaining : 0,
        unit_price_cents: line.unit_price_cents,
      },
    ];
  });
}
