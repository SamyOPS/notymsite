/**
 * Import de l'export clients du logiciel de gestion dans la facturation
 * (table privée billing_customers).
 *
 *   npm run import:clients -- <client.csv> --dry-run [--out controle.csv]
 *   npm run import:clients -- <client.csv> --apply
 *
 * --dry-run : n'écrit rien, produit un fichier de contrôle (Excel).
 * --apply   : crée les clients dont le code ERP n'est pas encore présent (noté
 *             dans les notes internes de la fiche). Les fiches existantes ne
 *             sont jamais modifiées : on peut relancer sans risque. Un client
 *             créé à la main avec le même nom n'est pas dupliqué.
 *
 * Utilise SUPABASE_SECRET_KEY (.env.local) : à lancer sur un poste de confiance.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import {
  buildCustomerImport,
  customersReviewCsv,
  erpCodesFromNotes,
  readErpCustomerRows,
} from "../lib/import/customers";
import type { Database, TablesInsert } from "../types/database";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const apply = args.includes("--apply");
const dryRun = args.includes("--dry-run");
const outIndex = args.indexOf("--out");
const out = outIndex >= 0 ? args[outIndex + 1] : undefined;

if (!file || apply === dryRun) {
  console.error("Usage : npm run import:clients -- <client.csv> (--dry-run [--out controle.csv] | --apply)");
  process.exit(1);
}

const plan = buildCustomerImport(readErpCustomerRows(readFileSync(file, "utf8")));
const count = (test: (c: (typeof plan.customers)[number]) => boolean) => plan.customers.filter(test).length;

console.log(`Clients à importer : ${plan.customers.length}`);
console.log(`  Professionnels : ${count((c) => c.customer.kind === "company")} · particuliers : ${count((c) => c.customer.kind === "individual")}`);
console.log(`  Avec SIREN : ${count((c) => c.customer.siren !== "")} · avec n° de TVA : ${count((c) => c.customer.vat_number !== "")}`);
console.log(`  Hors de France : ${count((c) => c.customer.country !== "France")}`);
console.log(`  Avec une remarque à vérifier : ${count((c) => c.remarks.length > 0)}`);
console.log(`Lignes écartées : ${plan.skipped.length}`);
for (const s of plan.skipped) console.log(`  - ${s.code} ${s.name} (${s.reason})`);

if (dryRun) {
  const target = out ?? "controle-clients.csv";
  writeFileSync(target, customersReviewCsv(plan), "utf8");
  console.log(`Fichier de contrôle : ${target}`);
  process.exit(0);
}

try {
  process.loadEnvFile(".env.local");
} catch {
  // Variables déjà définies dans l'environnement.
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) {
  console.error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SECRET_KEY sont nécessaires (.env.local).");
  process.exit(1);
}
const supabase = createClient<Database>(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Codes ERP déjà importés, et noms des fiches créées à la main. */
async function existingCustomers() {
  const codes = new Set<string>();
  const manualNames = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("billing_customers")
      .select("name, notes")
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    for (const row of data) {
      const found = erpCodesFromNotes(row.notes);
      if (found.length) for (const code of found) codes.add(code);
      else manualNames.add(row.name.trim().toLowerCase());
    }
    if (data.length < 1000) return { codes, manualNames, total: from + data.length };
  }
}

// Une connexion coupée pendant un envoi peut laisser un lot inséré sans
// réponse : chaque nouvel essai relit les codes déjà présents et n'envoie
// que les clients manquants.
const BATCH = 200;
let inserted = 0;
for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    const existing = await existingCustomers();
    const missing = plan.customers.filter(
      (c) =>
        !c.codes.some((code) => existing.codes.has(code)) &&
        !existing.manualNames.has(c.customer.name.toLowerCase()),
    );
    if (attempt === 1) {
      console.log(`Déjà présents : ${plan.customers.length - missing.length}`);
      for (const c of plan.customers) {
        if (existing.manualNames.has(c.customer.name.toLowerCase())) {
          console.log(`  - ${c.codes.join(", ")} ${c.customer.name} : fiche du même nom créée à la main, non dupliquée`);
        }
      }
    }
    if (missing.length === 0) break;
    for (let i = 0; i < missing.length; i += BATCH) {
      const rows: TablesInsert<"billing_customers">[] = missing.slice(i, i + BATCH).map((c) => c.customer);
      const { error } = await supabase.from("billing_customers").insert(rows);
      if (error) throw error;
      inserted += rows.length;
      console.log(`  ${inserted} clients créés…`);
    }
    break;
  } catch (error) {
    if (attempt === 5) throw error;
    console.warn(`Envoi interrompu (${error instanceof Error ? error.message : String(error)}), nouvel essai…`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
}

const { codes, total } = await existingCustomers();
console.log(`Terminé : ${inserted} clients créés. Clients dans la facturation : ${total} (dont ${codes.size} codes ERP).`);
