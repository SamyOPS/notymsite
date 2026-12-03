import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import {
  companyLines,
  customerLines,
  legalMentions,
  type CompanyInfo,
  type CustomerInfo,
} from "./company";
import type { VatBreakdownRow } from "./compute";
import { formatDate } from "./dates";
import { formatEuros, formatPercent, formatQuantity } from "./money";

/**
 * PDF remis au client. Ce type ne contient volontairement aucun coût
 * d'achat ni aucune marge : ces données ne peuvent pas s'y glisser.
 */
export type PdfLine = {
  designation: string;
  reference: string;
  unit: string;
  quantity_milli: number;
  unit_price_cents: number;
  discount_bp: number;
  vat_rate_bp: number;
  line_net_cents: number;
};

export type PdfInput = {
  kind: "invoice" | "quote" | "credit_note";
  /** null : brouillon (aperçu sans valeur). */
  number: string | null;
  issueDate: string;
  saleDate: string | null;
  dueDate: string | null;
  company: CompanyInfo;
  customer: CustomerInfo;
  lines: PdfLine[];
  totalHt: number;
  totalVat: number;
  totalTtc: number;
  vatBreakdown: VatBreakdownRow[];
  paymentTermsText: string;
  notes: string;
  source?: { number: string; issueDate: string } | null;
};

const TITLES = { invoice: "FACTURE", quote: "DEVIS", credit_note: "AVOIR" };
const LABELS = { invoice: "Facture", quote: "Devis", credit_note: "Avoir" };

const PAGE = { width: 595.28, height: 841.89, margin: 40 };
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.38, 0.38, 0.38);
const RULE = rgb(0.75, 0.75, 0.75);
const SHADE = rgb(0.94, 0.94, 0.94);

type Fonts = { regular: PDFFont; bold: PDFFont };

/**
 * Les polices standard du PDF ne couvrent que l'encodage WinAnsi : espaces
 * fines, signe moins typographique ou emoji sont remplacés.
 */
function sanitizer(font: PDFFont): (text: string) => string {
  const supported = new Set(font.getCharacterSet());
  return (text) =>
    Array.from(
      text
        .replace(/[   ]/g, " ")
        .replace(/−/g, "-")
        .replace(/[\r\t]/g, " "),
    )
      .map((char) =>
        char === "\n" || supported.has(char.codePointAt(0) ?? 0) ? char : "?",
      )
      .join("");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let current = "";
    for (const word of paragraph.split(/ +/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      // Mot plus long que la colonne : coupé.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width)
          cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      current = rest;
    }
    lines.push(current);
  }
  return lines;
}

// Colonnes du tableau (largeur utile 515 pt).
const COLUMNS = [
  { key: "designation", label: "Désignation", width: 215, align: "left" },
  { key: "quantity", label: "Qté", width: 50, align: "right" },
  { key: "price", label: "PU HT", width: 70, align: "right" },
  { key: "discount", label: "Remise", width: 45, align: "right" },
  { key: "vat", label: "TVA", width: 45, align: "right" },
  { key: "total", label: "Total HT", width: 90, align: "right" },
] as const;

export async function renderDocumentPdf(input: PdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const clean = sanitizer(fonts.regular);
  const title = `${LABELS[input.kind]} ${input.number ?? "(brouillon)"}`;
  pdf.setTitle(clean(title));
  pdf.setAuthor(clean(input.company.trade_name || input.company.legal_name));
  pdf.setCreator("Facturation");
  pdf.setProducer("Facturation");
  pdf.setLanguage("fr-FR");

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const left = PAGE.margin;
  const right = PAGE.width - PAGE.margin;
  const bottom = PAGE.margin + 30;

  const text = (
    value: string,
    x: number,
    yPos: number,
    options: { size?: number; bold?: boolean; color?: typeof INK; align?: "left" | "right" } = {},
  ) => {
    const size = options.size ?? 9;
    const font = options.bold ? fonts.bold : fonts.regular;
    const safe = clean(value);
    const drawX =
      options.align === "right" ? x - font.widthOfTextAtSize(safe, size) : x;
    page.drawText(safe, { x: drawX, y: yPos, size, font, color: options.color ?? INK });
  };

  const newPage = () => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    pages.push(page);
    y = PAGE.height - PAGE.margin;
    if (!input.number) {
      page.drawText("BROUILLON - SANS VALEUR", {
        x: 120,
        y: 380,
        size: 40,
        font: fonts.bold,
        color: rgb(0.85, 0.85, 0.85),
        opacity: 0.6,
      });
    }
  };

  const tableHeader = () => {
    page.drawRectangle({ x: left, y: y - 16, width: right - left, height: 18, color: SHADE });
    let x = left;
    for (const column of COLUMNS) {
      const tx = column.align === "right" ? x + column.width - 4 : x + 4;
      text(column.label, tx, y - 11, { bold: true, align: column.align });
      x += column.width;
    }
    y -= 22;
  };

  // --- En-tête --------------------------------------------------------------
  newPage();
  const companyName = input.company.trade_name || input.company.legal_name;
  text(companyName, left, y - 14, { size: 14, bold: true });
  let cy = y - 30;
  for (const line of companyLines(input.company)) {
    for (const part of wrap(clean(line), fonts.regular, 8.5, 250)) {
      text(part, left, cy, { size: 8.5, color: MUTED });
      cy -= 11;
    }
  }

  text(TITLES[input.kind], right, y - 16, { size: 18, bold: true, align: "right" });
  let hy = y - 34;
  const meta: [string, string][] = [
    ["N°", input.number ?? "Brouillon"],
    ["Date", formatDate(input.issueDate)],
  ];
  if (input.saleDate && input.saleDate !== input.issueDate) {
    meta.push(["Date de livraison", formatDate(input.saleDate)]);
  }
  if (input.kind === "invoice" && input.dueDate) meta.push(["Échéance", formatDate(input.dueDate)]);
  if (input.kind === "quote" && input.dueDate) meta.push(["Valable jusqu'au", formatDate(input.dueDate)]);
  if (input.kind === "credit_note" && input.source) {
    meta.push(["Facture d'origine", input.source.number]);
  }
  for (const [label, value] of meta) {
    text(`${label} : `, right - 110, hy, { color: MUTED, align: "right" });
    text(value, right, hy, { bold: true, align: "right" });
    hy -= 13;
  }

  // Bloc client
  const boxTop = Math.min(hy - 8, y - 100);
  const customer = customerLines(input.customer);
  const boxLines = customer.flatMap((line) => wrap(clean(line), fonts.regular, 9.5, 225));
  const boxHeight = 24 + boxLines.length * 12.5;
  const boxX = right - 245;
  page.drawRectangle({
    x: boxX,
    y: boxTop - boxHeight,
    width: 245,
    height: boxHeight,
    borderColor: RULE,
    borderWidth: 0.8,
  });
  text(input.kind === "quote" ? "Client" : "Facturé à", boxX + 10, boxTop - 14, {
    size: 8,
    color: MUTED,
  });
  let by = boxTop - 28;
  boxLines.forEach((line, index) => {
    text(line, boxX + 10, by, { size: 9.5, bold: index === 0 });
    by -= 12.5;
  });

  y = Math.min(cy, boxTop - boxHeight) - 24;

  // --- Lignes ---------------------------------------------------------------
  tableHeader();
  for (const line of input.lines) {
    const label = line.reference.trim()
      ? `${line.designation} (réf. ${line.reference.trim()})`
      : line.designation;
    const designation = wrap(clean(label), fonts.regular, 9, COLUMNS[0].width - 8);
    const height = designation.length * 11 + 8;
    if (y - height < bottom) {
      newPage();
      tableHeader();
    }
    const quantity = `${formatQuantity(line.quantity_milli)}${line.unit.trim() ? ` ${line.unit.trim()}` : ""}`;
    const cells = [
      "",
      quantity,
      formatEuros(line.unit_price_cents),
      line.discount_bp ? formatPercent(line.discount_bp) : "",
      formatPercent(line.vat_rate_bp),
      formatEuros(line.line_net_cents),
    ];
    designation.forEach((part, index) => text(part, left + 4, y - 9 - index * 11));
    let x = left;
    COLUMNS.forEach((column, index) => {
      if (index > 0) text(cells[index] ?? "", x + column.width - 4, y - 9, { align: "right" });
      x += column.width;
    });
    y -= height;
    page.drawLine({
      start: { x: left, y: y + 2 },
      end: { x: right, y: y + 2 },
      thickness: 0.4,
      color: RULE,
    });
  }

  // --- Totaux ---------------------------------------------------------------
  const totals: [string, string, boolean][] = [["Total HT", formatEuros(input.totalHt), false]];
  if (input.company.vat_regime === "normal") {
    for (const row of input.vatBreakdown) {
      totals.push([
        `TVA ${formatPercent(row.rate_bp)} sur ${formatEuros(row.base_cents)}`,
        formatEuros(row.vat_cents),
        false,
      ]);
    }
  }
  totals.push([
    input.kind === "invoice" ? "Total TTC - Net à payer" : input.kind === "credit_note" ? "Total TTC de l'avoir" : "Total TTC",
    formatEuros(input.totalTtc),
    true,
  ]);
  const totalsHeight = totals.length * 16 + 10;
  if (y - totalsHeight < bottom) newPage();
  y -= 8;
  for (const [label, value, strong] of totals) {
    if (strong) {
      // Espace avant le bandeau du total, qui ne doit pas couvrir la ligne précédente.
      y -= 6;
      page.drawRectangle({ x: right - 250, y: y - 16, width: 250, height: 20, color: SHADE });
    }
    text(label, right - 110, y - 10, { bold: strong, align: "right", size: strong ? 10 : 9 });
    text(value, right - 4, y - 10, { bold: strong, align: "right", size: strong ? 10 : 9 });
    y -= strong ? 22 : 15;
  }
  y -= 12;

  // --- Mentions, conditions, notes -----------------------------------------
  const paragraphs = legalMentions({
    kind: input.kind,
    company: input.company,
    customer: input.customer,
    dueDate: input.dueDate,
    paymentTermsText: input.paymentTermsText,
    source: input.source,
  });
  if (input.kind === "invoice" && input.company.iban.trim()) {
    paragraphs.push(
      `Règlement par virement : IBAN ${input.company.iban.trim()}${input.company.bic.trim() ? ` - BIC ${input.company.bic.trim()}` : ""}.`,
    );
  }
  if (input.notes.trim()) paragraphs.push(input.notes.trim());
  for (const paragraph of paragraphs) {
    const lines = wrap(clean(paragraph), fonts.regular, 8.5, right - left);
    if (y - lines.length * 11 < bottom) newPage();
    for (const line of lines) {
      text(line, left, y, { size: 8.5, color: MUTED });
      y -= 11;
    }
    y -= 3;
  }

  if (input.kind === "quote") {
    if (y - 70 < bottom) newPage();
    y -= 10;
    text("Bon pour accord - date et signature du client :", right - 245, y, { size: 9 });
    page.drawRectangle({
      x: right - 245,
      y: y - 60,
      width: 245,
      height: 50,
      borderColor: RULE,
      borderWidth: 0.8,
    });
  }

  // --- Pied de page ---------------------------------------------------------
  const footer = input.company.invoice_footer.trim();
  pages.forEach((p, index) => {
    page = p;
    if (footer) {
      wrap(clean(footer), fonts.regular, 7.5, right - left - 60)
        .slice(0, 2)
        .forEach((line, i) => text(line, left, PAGE.margin - i * 9, { size: 7.5, color: MUTED }));
    }
    text(`Page ${index + 1}/${pages.length}`, right, PAGE.margin, {
      size: 7.5,
      color: MUTED,
      align: "right",
    });
  });

  return pdf.save();
}

/** Nom de fichier du PDF : « Facture-F-2026-0001.pdf ». */
export function pdfFileName(kind: PdfInput["kind"], number: string | null): string {
  return `${LABELS[kind]}-${number ?? "brouillon"}.pdf`;
}
