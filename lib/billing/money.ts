/**
 * Calculs monétaires de la facturation, en entiers exacts :
 * - montants en centimes, quantités en millièmes, taux en points de base
 *   (2000 = 20 %) ;
 * - un seul arrondi par ligne, au centime le plus proche, demi-centime
 *   arrondi en s'éloignant de zéro : c'est le comportement de round() sur
 *   le type numeric de PostgreSQL. Les montants affichés, enregistrés,
 *   exportés et imprimés sont donc identiques.
 */

/** Division entière arrondie au plus proche, demi en s'éloignant de zéro. */
export function roundDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator === BigInt(0)) throw new Error("Division par zéro");
  const negative = numerator < BigInt(0) !== denominator < BigInt(0);
  const n = numerator < BigInt(0) ? -numerator : numerator;
  const d = denominator < BigInt(0) ? -denominator : denominator;
  const q = (n * BigInt(2) + d) / (d * BigInt(2));
  return negative ? -q : q;
}

function toSafeNumber(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error("Montant hors limites");
  return n;
}

/** Montant HT d'une ligne : quantité × prix unitaire × (1 − remise). */
export function lineNetCents(
  quantityMilli: number,
  unitPriceCents: number,
  discountBp = 0,
): number {
  return toSafeNumber(
    roundDiv(
      BigInt(quantityMilli) *
        BigInt(unitPriceCents) *
        BigInt(10000 - discountBp),
      BigInt(10_000_000),
    ),
  );
}

/** Coût d'achat d'une ligne ; null si le coût unitaire est inconnu. */
export function lineCostCents(
  quantityMilli: number,
  unitCostCents: number | null,
): number | null {
  if (unitCostCents === null) return null;
  return toSafeNumber(
    roundDiv(BigInt(quantityMilli) * BigInt(unitCostCents), BigInt(1000)),
  );
}

/** TVA d'une base HT à un taux donné (arrondie une fois par taux). */
export function vatCents(baseCents: number, rateBp: number): number {
  return toSafeNumber(
    roundDiv(BigInt(baseCents) * BigInt(rateBp), BigInt(10000)),
  );
}

// ---------------------------------------------------------------------------
// Saisie (clavier numérique français : virgule ou point)
// ---------------------------------------------------------------------------

function normalizeNumber(value: string): string {
  return value
    .trim()
    .replace(/[\s  €%]/g, "")
    .replace(",", ".");
}

/**
 * « 12,5 » → 1250 centimes. Vide → null. Invalide (lettres, négatif, plus de
 * deux décimales, plus d'un milliard) → undefined.
 */
export function parseEuros(value: string): number | null | undefined {
  const v = normalizeNumber(value);
  if (v === "") return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return undefined;
  const [units = "0", decimals = ""] = v.split(".");
  return Number(units) * 100 + Number(decimals.padEnd(2, "0"));
}

/** « 2,5 » → 2500 millièmes ; strictement positif, trois décimales au plus. */
export function parseQuantity(value: string): number | null | undefined {
  const v = normalizeNumber(value);
  if (v === "") return null;
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(v)) return undefined;
  const [units = "0", decimals = ""] = v.split(".");
  const milli = Number(units) * 1000 + Number(decimals.padEnd(3, "0"));
  return milli > 0 ? milli : undefined;
}

/** « 5,5 » → 550 points de base ; entre 0 et 100 %, deux décimales au plus. */
export function parsePercent(value: string): number | null | undefined {
  const v = normalizeNumber(value);
  if (v === "") return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return undefined;
  const [units = "0", decimals = ""] = v.split(".");
  const bp = Number(units) * 100 + Number(decimals.padEnd(2, "0"));
  return bp <= 10000 ? bp : undefined;
}

// ---------------------------------------------------------------------------
// Affichage (espaces insécables : pas de retour à la ligne dans un montant)
// ---------------------------------------------------------------------------

const NBSP = " ";

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** 123456 → « 1 234,56 € » (calcul exact, sans passer par les flottants). */
export function formatEuros(cents: number): string {
  return `${formatAmount(cents)}${NBSP}€`;
}

/** 123456 → « 1 234,56 » */
export function formatAmount(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const units = Math.trunc(abs / 100);
  const decimals = String(abs % 100).padStart(2, "0");
  return `${negative ? "−" : ""}${groupThousands(String(units))},${decimals}`;
}

/** Valeur à remettre dans un champ de saisie : 1250 → « 12,50 ». */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const units = Math.trunc(cents / 100);
  const decimals = String(Math.abs(cents) % 100).padStart(2, "0");
  return `${units},${decimals}`;
}

/** 2500 → « 2,5 » ; 10000 → « 10 ». */
export function formatQuantity(milli: number): string {
  const units = Math.trunc(milli / 1000);
  const rest = String(Math.abs(milli) % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return rest ? `${groupThousands(String(units))},${rest}` : groupThousands(String(units));
}

/** Valeur de champ pour une quantité : 2500 → « 2,5 ». */
export function quantityToInput(milli: number | null | undefined): string {
  if (milli === null || milli === undefined) return "";
  return formatQuantity(milli).replace(/ /g, "");
}

/** 550 → « 5,5 % » ; 2000 → « 20 % ». */
export function formatPercent(bp: number): string {
  return `${percentToInput(bp)}${NBSP}%`;
}

/** 550 → « 5,5 » */
export function percentToInput(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return "";
  const units = Math.trunc(bp / 100);
  const rest = String(bp % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return rest ? `${units},${rest}` : String(units);
}

/** Taux de marge sur le prix de vente HT, en points de base (null si vente nulle). */
export function marginRateBp(marginCents: number, salesCents: number): number | null {
  if (salesCents === 0) return null;
  return toSafeNumber(roundDiv(BigInt(marginCents) * BigInt(10000), BigInt(salesCents)));
}
