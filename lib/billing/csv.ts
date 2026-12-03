/**
 * CSV pour Excel ou LibreOffice en français : séparateur « ; », BOM UTF-8
 * (accents lisibles), fins de ligne CRLF, montants « 1234,56 » sans
 * séparateur de milliers (reconnus comme nombres).
 */

export type CsvCell = string | number | null | undefined;

function escapeCell(cell: CsvCell): string {
  if (cell === null || cell === undefined) return "";
  let text = String(cell);
  // Une cellule commençant par =, +, - ou @ serait interprétée comme une
  // formule par le tableur : on la neutralise (sauf pour les nombres).
  if (
    typeof cell === "string" &&
    /^[=+\-@\t\r]/.test(text) &&
    !/^-\d+(,\d+)?$/.test(text)
  ) {
    text = `'${text}`;
  }
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  return `﻿${rows.map((row) => row.map(escapeCell).join(";")).join("\r\n")}\r\n`;
}

/** 123456 → « 1234,56 » ; −500 → « -5,00 ». */
export function csvAmount(cents: number | null): string {
  if (cents === null) return "";
  const negative = cents < 0;
  const abs = Math.abs(cents);
  return `${negative ? "-" : ""}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/** 2500 → « 2,5 » */
export function csvQuantity(milli: number): string {
  const negative = milli < 0;
  const abs = Math.abs(milli);
  const rest = String(abs % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return `${negative ? "-" : ""}${Math.trunc(abs / 1000)}${rest ? `,${rest}` : ""}`;
}
