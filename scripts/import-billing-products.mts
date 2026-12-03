/**
 * Import de l'export produits du logiciel de gestion dans la facturation
 * (table privée billing_products) : libellé, référence, prix de vente, prix
 * d'achat (prix de revient) et TVA selon la famille.
 *
 *   npm run import:facturation -- <export.csv> --dry-run [--out controle.csv]
 *   npm run import:facturation -- <export.csv> --apply
 *
 * --dry-run : n'écrit rien, produit un fichier de contrôle (Excel).
 * --apply   : crée les produits dont la référence n'existe pas encore. Les
 *             produits déjà présents (créés à la main ou par un import
 *             précédent) ne sont jamais modifiés : on peut relancer sans risque.
 *
 * Utilise SUPABASE_SECRET_KEY (.env.local) : à lancer sur un poste de confiance.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { billingReviewCsv, buildBillingImport, readErpBillingRows } from "../lib/import/billing";
import type { Database, TablesInsert } from "../types/database";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const apply = args.includes("--apply");
const dryRun = args.includes("--dry-run");
const outIndex = args.indexOf("--out");
const out = outIndex >= 0 ? args[outIndex + 1] : undefined;

if (!file || apply === dryRun) {
  console.error("Usage : npm run import:facturation -- <export.csv> (--dry-run [--out controle.csv] | --apply)");
  process.exit(1);
}

const plan = buildBillingImport(readErpBillingRows(readFileSync(file, "utf8")));
const count = (test: (p: (typeof plan.products)[number]) => boolean) => plan.products.filter(test).length;

console.log(`Produits à importer : ${plan.products.length}`);
console.log(`  TVA 5,5 % : ${count((p) => p.vat_rate_bp === 550)} · TVA 20 % : ${count((p) => p.vat_rate_bp === 2000)}`);
console.log(`  Prix de vente à saisir : ${count((p) => p.sale_price_cents === 0)}`);
console.log(`  Prix d'achat inconnu : ${count((p) => p.purchase_price_cents === null)}`);
console.log(`Références en double dans l'export (un seul produit, prix le plus haut) : ${plan.duplicates.length}`);
console.log(`Lignes écartées : ${plan.skipped.length}`);
for (const s of plan.skipped) console.log(`  - ${s.reference} ${s.label} (${s.reason})`);

if (dryRun) {
  const target = out ?? "controle-facturation.csv";
  writeFileSync(target, billingReviewCsv(plan), "utf8");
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

/** Références déjà présentes (en minuscules, comme l'index unique). */
async function existingReferences(): Promise<Set<string>> {
  const references = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("billing_products")
      .select("reference")
      .neq("reference", "")
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    for (const row of data) references.add(row.reference.toLowerCase());
    if (data.length < 1000) return references;
  }
}

// Une connexion coupée pendant un envoi peut laisser un lot inséré sans
// réponse : chaque nouvel essai relit les références déjà présentes et
// n'envoie que les manquantes (l'index unique empêche tout doublon).
const BATCH = 250;
let inserted = 0;
for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    const existing = await existingReferences();
    const missing = plan.products.filter((p) => !existing.has(p.reference.toLowerCase()));
    if (attempt === 1) console.log(`Déjà présents : ${plan.products.length - missing.length}`);
    if (missing.length === 0) break;
    for (let i = 0; i < missing.length; i += BATCH) {
      const rows: TablesInsert<"billing_products">[] = missing.slice(i, i + BATCH).map((p) => ({
        name: p.name,
        reference: p.reference,
        sale_price_cents: p.sale_price_cents,
        purchase_price_cents: p.purchase_price_cents,
        vat_rate_bp: p.vat_rate_bp,
      }));
      const { error } = await supabase.from("billing_products").insert(rows);
      if (error) throw error;
      inserted += rows.length;
      console.log(`  ${inserted} produits créés…`);
    }
    break;
  } catch (error) {
    if (attempt === 5) throw error;
    console.warn(`Envoi interrompu (${error instanceof Error ? error.message : String(error)}), nouvel essai…`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
}

const total = (await existingReferences()).size;
console.log(`Terminé : ${inserted} produits créés. Produits avec référence dans la facturation : ${total}.`);
