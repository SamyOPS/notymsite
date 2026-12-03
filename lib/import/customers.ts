import { toCsv } from "../billing/csv";
import { customerSchema, type CustomerInput } from "../billing/schemas";
import { isValidSiren, isValidSiret } from "../validation/siret";
import { parseCsv } from "./erp";

/**
 * Export clients du logiciel de gestion (CSV) → clients de la facturation
 * (table privée billing_customers).
 *
 * - raison sociale comme nom ; sans raison sociale : « Prénom Nom », importé
 *   comme particulier (à vérifier) ;
 * - SIREN tiré du SIRET, ou du n° de TVA français s'il manque, clé vérifiée ;
 * - rien n'est inventé : une valeur inutilisable (SIRET tronqué, n° de TVA
 *   sans préfixe…) n'est pas reprise dans la fiche, mais reste dans les notes
 *   internes et est signalée dans le fichier de contrôle ;
 * - le code client de l'ERP est gardé dans les notes (internes, jamais
 *   imprimées) : relancer l'import ne crée pas de doublon ;
 * - fournisseurs et compte de test écartés ; lignes strictement identiques
 *   (même client saisi deux fois) fusionnées.
 */

export type ErpCustomerRow = {
  code: string;
  company: string;
  lastName: string;
  firstName: string;
  group: string;
  postalCode: string;
  city: string;
  phone: string;
  address: string;
  siret: string;
  vat: string;
};

export type CustomerImport = {
  /** Codes clients de l'ERP (plusieurs si lignes identiques fusionnées). */
  codes: string[];
  group: string;
  customer: CustomerInput;
  remarks: string[];
};

export type CustomerImportPlan = {
  customers: CustomerImport[];
  skipped: Array<{ code: string; name: string; reason: string }>;
};

const HEADERS = {
  code: "Code",
  company: "Société",
  lastName: "Nom",
  firstName: "Prénom",
  group: "Group",
  postalCode: "Code Postal",
  city: "Ville",
  phone: "Coordonnées: Telephone 1",
  address: "Adresse de facturation: 1",
  siret: "Information Société: No Siret",
  vat: "No TVA Intracom",
} as const;

/** Pays déduit du préfixe du n° de TVA intracommunautaire. */
const COUNTRY_BY_VAT_PREFIX: Record<string, string> = {
  BE: "Belgique",
  DE: "Allemagne",
  ES: "Espagne",
  IT: "Italie",
  LU: "Luxembourg",
  NL: "Pays-Bas",
  PL: "Pologne",
  PT: "Portugal",
};

const clean = (value: string) => value.replace(/\s+/g, " ").trim();

export function readErpCustomerRows(text: string): ErpCustomerRow[] {
  const [header, ...lines] = parseCsv(text);
  if (!header) throw new Error("Fichier vide.");
  const names = header.map((h) => h.replace(/^﻿/, "").trim());
  const index = (name: string) => {
    const i = names.indexOf(name);
    if (i === -1) throw new Error(`Colonne « ${name} » introuvable.`);
    return i;
  };
  const col = Object.fromEntries(
    Object.entries(HEADERS).map(([key, name]) => [key, index(name)]),
  ) as Record<keyof ErpCustomerRow, number>;
  return lines
    .filter((cells) => cells.some((cell) => cell.trim() !== ""))
    .map((cells) => {
      const cell = (key: keyof ErpCustomerRow) => cells[col[key]] ?? "";
      return {
        code: clean(cell("code")),
        company: cell("company"),
        lastName: cell("lastName"),
        firstName: cell("firstName"),
        group: clean(cell("group")),
        postalCode: cell("postalCode"),
        city: cell("city"),
        phone: cell("phone"),
        address: cell("address"),
        siret: cell("siret"),
        vat: cell("vat"),
      };
    });
}

/** « 07.61.96.07.86 » ou « 0761960786 » → « 07 61 96 07 86 » ; autre format inchangé. */
export function formatPhone(raw: string): string {
  const value = clean(raw);
  const digits = value.replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits) && /^[\d\s.-]+$/.test(value)) return digits.replace(/(\d{2})(?=\d)/g, "$1 ");
  return value;
}

/** Retire le « , 60100 CREIL » recopié en fin d'adresse (déjà dans code postal et ville). */
export function cleanAddress(address: string, postalCode: string): string {
  let value = clean(address);
  if (/^\d{5}$/.test(postalCode)) {
    const at = value.search(new RegExp(`[\\s,]+${postalCode}(?:\\s|$)`));
    if (at > 0) value = value.slice(0, at);
  }
  return value.replace(/[\s,]+$/, "");
}

/** Clé du n° de TVA français : FR + clé + SIREN. */
export function frenchVatKey(siren: string): number {
  return (12 + 3 * (Number(siren) % 97)) % 97;
}

const sameWords = (a: string, b: string) => {
  const words = (v: string) => v.toUpperCase().split(" ").sort().join(" ");
  return words(a) === words(b);
};

type Mapped = { fields: CustomerFields; notes: string[]; remarks: string[] };
type CustomerFields = Omit<CustomerInput, "notes" | "email">;

function mapRow(row: ErpCustomerRow): Mapped {
  const notes: string[] = [];
  const remarks: string[] = [];

  let postalCode = clean(row.postalCode);
  let city = clean(row.city);
  if (!/\d/.test(postalCode) && /^\d{5}$/.test(city)) {
    [postalCode, city] = [city, postalCode];
    remarks.push("code postal et ville inversés dans l'export (corrigé)");
  }

  let vat = "";
  let country = "France";
  const vatRaw = row.vat.replace(/\s/g, "").toUpperCase();
  if (vatRaw) {
    if (/^[A-Z]{2}[A-Z0-9]{2,13}$/.test(vatRaw)) {
      vat = vatRaw;
      const prefix = vat.slice(0, 2);
      if (prefix !== "FR") {
        const found = COUNTRY_BY_VAT_PREFIX[prefix];
        if (found) country = found;
        else remarks.push(`pays à vérifier (n° de TVA ${prefix})`);
      }
    } else {
      notes.push(`N° de TVA dans l'export (non repris) : ${clean(row.vat)}`);
      remarks.push(`n° de TVA « ${clean(row.vat)} » sans préfixe pays : non repris`);
    }
  }
  const foreign = country !== "France";

  let siren = "";
  const siretDigits = row.siret.replace(/\D/g, "");
  if (siretDigits) {
    notes.push(`${foreign ? "Identifiant d'entreprise" : "SIRET"} dans l'export : ${clean(row.siret)}`);
    if (!foreign) {
      const candidate = siretDigits.slice(0, 9);
      if (siretDigits.length < 9) {
        remarks.push(`SIRET incomplet « ${clean(row.siret)} » : SIREN non repris`);
      } else if (!isValidSiren(candidate)) {
        remarks.push(`SIREN ${candidate} invalide (clé de contrôle) : non repris`);
      } else {
        siren = candidate;
        if (siretDigits.length !== 14) remarks.push(`SIRET incomplet (${siretDigits.length} chiffres) : seul le SIREN est repris`);
        else if (!isValidSiret(siretDigits)) remarks.push("SIRET invalide (clé de contrôle) : seul le SIREN est repris");
      }
    }
  }

  if (vat.startsWith("FR")) {
    const vatSiren = vat.slice(4);
    if (!/^FR[0-9A-Z]{2}\d{9}$/.test(vat)) {
      remarks.push("n° de TVA français mal formé");
    } else {
      const key = vat.slice(2, 4);
      if (/^\d{2}$/.test(key) && Number(key) !== frenchVatKey(vatSiren)) remarks.push("clé du n° de TVA incohérente");
      if (!siren && isValidSiren(vatSiren)) {
        siren = vatSiren;
        remarks.push("SIREN repris du n° de TVA");
      } else if (siren && vatSiren !== siren) {
        remarks.push(`n° de TVA (SIREN ${vatSiren}) différent du SIRET`);
      }
    }
  }

  if (!foreign && !/^\d{5}$/.test(postalCode)) {
    remarks.push(postalCode ? `code postal « ${postalCode} » à vérifier` : "code postal manquant : adresse et pays à vérifier");
  }

  const company = clean(row.company);
  const person = clean(`${row.firstName} ${row.lastName}`);
  const kind = company || siren || vat ? "company" : "individual";
  if (!company) {
    remarks.push(
      kind === "individual"
        ? "pas de raison sociale dans l'export : importé comme particulier, à vérifier"
        : "pas de raison sociale dans l'export : nom à vérifier",
    );
  }

  const phone = formatPhone(row.phone);
  if (phone && !/^0\d( \d{2}){4}$/.test(phone)) remarks.push(`téléphone « ${phone} » à vérifier`);

  return {
    fields: {
      kind,
      name: company || person,
      contact_name: company && person && !sameWords(company, person) ? person : "",
      phone,
      address_line: cleanAddress(row.address, postalCode),
      postal_code: postalCode,
      city,
      country,
      siren,
      vat_number: vat,
    },
    notes,
    remarks,
  };
}

/** Notes internes de la fiche : code ERP d'abord (relu par erpCodesFromNotes). */
function importNotes(codes: string[], group: string, extra: string[]): string {
  return [`Code ERP : ${codes.join(", ")}`, group && `Groupe ERP : ${group}`, ...extra].filter(Boolean).join("\n");
}

/** Codes ERP notés sur une fiche importée (vide pour un client créé à la main). */
export function erpCodesFromNotes(notes: string): string[] {
  const match = /^Code ERP : (.+)$/m.exec(notes);
  return match?.[1] ? match[1].split(",").map((code) => code.trim()).filter(Boolean) : [];
}

export function buildCustomerImport(
  rows: ErpCustomerRow[],
  { excludedGroups = ["FOURNISSEURS"] }: { excludedGroups?: string[] } = {},
): CustomerImportPlan {
  const skipped: CustomerImportPlan["skipped"] = [];
  const excluded = new Set(excludedGroups.map((g) => g.toUpperCase()));
  const merged = new Map<string, { codes: string[]; group: string; mapped: Mapped }>();

  for (const row of rows) {
    const label = clean(row.company) || clean(`${row.firstName} ${row.lastName}`);
    if (!row.code) {
      skipped.push({ code: "", name: label, reason: "code client vide" });
      continue;
    }
    if (excluded.has(row.group.toUpperCase())) {
      skipped.push({ code: row.code, name: label, reason: `groupe ${row.group}` });
      continue;
    }
    if (/compte de test/i.test(label)) {
      skipped.push({ code: row.code, name: label, reason: "compte de test" });
      continue;
    }
    if (!label) {
      skipped.push({ code: row.code, name: "", reason: "nom vide" });
      continue;
    }
    const mapped = mapRow(row);
    const key = JSON.stringify([row.group, mapped.fields, mapped.notes]);
    const same = merged.get(key);
    if (same) same.codes.push(row.code);
    else merged.set(key, { codes: [row.code], group: row.group, mapped });
  }

  const customers: CustomerImport[] = [];
  for (const { codes, group, mapped } of merged.values()) {
    const parsed = customerSchema.safeParse({
      ...mapped.fields,
      email: "",
      notes: importNotes(codes, group, mapped.notes),
    });
    if (!parsed.success) {
      skipped.push({
        code: codes.join(", "),
        name: mapped.fields.name,
        reason: parsed.error.issues.map((issue) => `${issue.path.join(".")} : ${issue.message}`).join(" ; "),
      });
      continue;
    }
    const remarks = [...mapped.remarks];
    if (codes.length > 1) remarks.unshift(`lignes identiques dans l'export (${codes.join(", ")}) : un seul client`);
    customers.push({ codes, group, customer: parsed.data, remarks });
  }

  // Signalés sans fusionner : même SIREN pour plusieurs établissements ou enseignes.
  const bySiren = new Map<string, CustomerImport[]>();
  for (const c of customers) {
    if (c.customer.siren) bySiren.set(c.customer.siren, [...(bySiren.get(c.customer.siren) ?? []), c]);
  }
  for (const group of bySiren.values()) {
    if (group.length < 2) continue;
    for (const c of group) {
      const others = group.filter((o) => o !== c).map((o) => `${o.codes[0]} ${o.customer.name}`);
      c.remarks.push(`même SIREN que ${others.join(", ")}`);
    }
  }
  return { customers, skipped };
}

/** Fichier de contrôle (Excel) : ce qui sera importé, et ce qui est à vérifier. */
export function customersReviewCsv(plan: CustomerImportPlan): string {
  const rows: string[][] = [
    ["Code ERP", "Nom", "Type", "Contact", "Groupe", "Adresse", "Code postal", "Ville", "Pays", "Téléphone", "SIREN", "N° TVA", "Remarques"],
  ];
  for (const { codes, group, customer: c, remarks } of plan.customers) {
    rows.push([
      codes.join(", "),
      c.name,
      c.kind === "company" ? "Professionnel" : "Particulier",
      c.contact_name,
      group,
      c.address_line,
      c.postal_code,
      c.city,
      c.country,
      c.phone,
      c.siren,
      c.vat_number,
      remarks.join(" ; "),
    ]);
  }
  for (const s of plan.skipped) {
    rows.push([s.code, s.name, "", "", "", "", "", "", "", "", "", "", `non importé : ${s.reason}`]);
  }
  return toCsv(rows);
}
