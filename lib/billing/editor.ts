import { centsToInput, parseEuros, parsePercent, parseQuantity, percentToInput, quantityToInput } from "./money";
import type { DraftInput, DraftLine } from "./schemas";

/**
 * Brouillon tel que saisi dans l'éditeur (champs texte, clavier français),
 * et sa conversion en données validables par le serveur.
 */

export type EditorLine = {
  key: string;
  product_id: string | null;
  designation: string;
  reference: string;
  unit: string;
  quantity: string;
  unit_price: string;
  discount: string;
  vat_rate_bp: number;
  /** Ligne libre seulement : coût d'achat unitaire HT saisi (vide = inconnu). */
  cost: string;
};

export type EditorDocument = {
  id: string;
  kind: "invoice" | "quote";
  customer_id: string | null;
  source_document_id: string | null;
  issue_date: string;
  sale_date: string;
  due_date: string;
  payment_terms_text: string;
  notes: string;
  lines: EditorLine[];
};

export type LineProblem = "designation" | "quantity" | "unit_price" | "discount" | "cost";

export const lineProblemLabel: Record<LineProblem, string> = {
  designation: "désignation manquante",
  quantity: "quantité invalide",
  unit_price: "prix invalide",
  discount: "remise invalide",
  cost: "coût invalide",
};

/** Coût d'achat actuel des produits (aperçu de la marge avant émission). */
export type CostLookup = (productId: string) => number | null;

export function parseEditorLine(
  line: EditorLine,
  costOf: CostLookup,
): { line: DraftLine | null; problems: LineProblem[] } {
  const problems: LineProblem[] = [];
  const quantity = parseQuantity(line.quantity);
  const price = parseEuros(line.unit_price);
  const discount = line.discount.trim() === "" ? 0 : parsePercent(line.discount);
  const cost = line.product_id
    ? costOf(line.product_id)
    : line.cost.trim() === ""
      ? null
      : parseEuros(line.cost);
  if (!line.designation.trim()) problems.push("designation");
  if (quantity === null || quantity === undefined) problems.push("quantity");
  if (price === null || price === undefined) problems.push("unit_price");
  if (discount === null || discount === undefined) problems.push("discount");
  if (cost === undefined) problems.push("cost");
  if (problems.length > 0) return { line: null, problems };
  return {
    line: {
      product_id: line.product_id,
      designation: line.designation.trim(),
      reference: line.reference.trim(),
      unit: line.unit.trim(),
      quantity_milli: quantity as number,
      unit_price_cents: price as number,
      discount_bp: discount as number,
      vat_rate_bp: line.vat_rate_bp,
      unit_cost_cents: (cost ?? null) as number | null,
    },
    problems,
  };
}

/** Brouillon envoyé au serveur : les lignes incomplètes sont écartées. */
export function editorToDraft(
  doc: EditorDocument,
  costOf: CostLookup,
): { draft: DraftInput; problems: Map<string, LineProblem[]> } {
  const problems = new Map<string, LineProblem[]>();
  const lines: DraftLine[] = [];
  for (const editorLine of doc.lines) {
    const parsed = parseEditorLine(editorLine, costOf);
    if (parsed.line) lines.push(parsed.line);
    else problems.set(editorLine.key, parsed.problems);
  }
  return {
    draft: {
      id: doc.id,
      kind: doc.kind,
      customer_id: doc.customer_id,
      source_document_id: doc.source_document_id,
      issue_date: doc.issue_date,
      sale_date: doc.sale_date || null,
      due_date: doc.due_date || null,
      payment_terms_text: doc.payment_terms_text,
      notes: doc.notes,
      lines,
    },
    problems,
  };
}

/** Ligne enregistrée → ligne de l'éditeur. */
export function lineToEditor(
  line: {
    id: string;
    product_id: string | null;
    designation: string;
    reference: string;
    unit: string;
    quantity_milli: number;
    unit_price_cents: number;
    discount_bp: number;
    vat_rate_bp: number;
    unit_cost_cents: number | null;
  },
): EditorLine {
  return {
    key: line.id,
    product_id: line.product_id,
    designation: line.designation,
    reference: line.reference,
    unit: line.unit,
    quantity: quantityToInput(line.quantity_milli),
    unit_price: centsToInput(line.unit_price_cents),
    discount: line.discount_bp ? percentToInput(line.discount_bp) : "",
    vat_rate_bp: line.vat_rate_bp,
    cost: line.product_id ? "" : centsToInput(line.unit_cost_cents),
  };
}
