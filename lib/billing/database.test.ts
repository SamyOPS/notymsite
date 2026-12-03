/**
 * Tests de la migration de facturation sur un vrai PostgreSQL (PGlite, en
 * mémoire). Les éléments propres à Supabase sont reproduits a minima : rôles
 * anon / authenticated / service_role, auth.uid() lu dans le jeton, droits
 * par défaut sur le schéma public, tables storage.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { remainingCreditLines } from "./credit";
import { buildMonthlyReport, type ReportDocument } from "./report";

const migrations = [
  "20261119100000_admin_schema.sql",
  "20261202100000_billing.sql",
].map((name) =>
  readFileSync(
    fileURLToPath(new URL(`../../supabase/migrations/${name}`, import.meta.url)),
    "utf8",
  ),
);

const SUPABASE_SHIM = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id), name text not null
);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
`;

const ADMIN = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

let db: PGlite;

type Role = { user: string } | "anon";

/** Exécute fn avec les droits d'un visiteur (anon) ou d'un compte connecté. */
async function as<T>(role: Role, fn: () => Promise<T>): Promise<T> {
  if (role === "anon") {
    await db.exec("set role anon");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  } else {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      role.user,
    ]);
  }
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

const admin = { user: ADMIN };
const other = { user: OTHER };

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const result = await rows<T>(sql, params);
  if (result.length !== 1) throw new Error(`${result.length} lignes : ${sql}`);
  return result[0] as T;
}

async function saveDraft(document: object, lines: object[]) {
  await db.query("select public.billing_save_draft($1::jsonb, $2::jsonb)", [
    JSON.stringify(document),
    JSON.stringify(lines),
  ]);
}

async function issue(id: string) {
  return one<{ issued_number: string; was_already_issued: boolean }>(
    "select * from public.billing_issue_document($1)",
    [id],
  );
}

async function stockOf(productId: string): Promise<number> {
  const result = await rows<{ stock_milli: string }>(
    "select stock_milli from public.billing_product_stock where product_id = $1",
    [productId],
  );
  return Number(result[0]?.stock_milli ?? 0);
}

/** Relevé du mois, avec les mêmes règles que l'application. */
async function report(month: string) {
  const from = `${month}-01`;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const to = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const documents = (
    await rows<Record<string, unknown>>(
      `select d.id, d.kind, d.number, d.issue_date::text, d.customer_snapshot ->> 'name' as customer_name,
              d.total_ht_cents, d.total_ttc_cents, d.total_cost_cents, d.cost_complete, d.total_restock_cost_cents
       from public.billing_documents d
       where d.kind in ('invoice', 'credit_note') and d.status = 'issued'
         and d.issue_date >= $1 and d.issue_date < $2`,
      [from, to],
    )
  ).map(
    (d) =>
      ({
        ...d,
        total_ht_cents: Number(d.total_ht_cents),
        total_ttc_cents: Number(d.total_ttc_cents),
        total_cost_cents: Number(d.total_cost_cents),
        total_restock_cost_cents: Number(d.total_restock_cost_cents),
      }) as ReportDocument,
  );
  const lines = (
    await rows<Record<string, unknown>>(
      `select document_id, product_id, designation, reference, quantity_milli, restock_quantity_milli,
              line_net_cents, line_cost_cents, line_restock_cost_cents
       from public.billing_document_lines where document_id = any($1::uuid[])`,
      [documents.map((d) => d.id)],
    )
  ).map((l) => ({
    document_id: l.document_id as string,
    product_id: l.product_id as string | null,
    designation: l.designation as string,
    reference: l.reference as string,
    quantity_milli: Number(l.quantity_milli),
    restock_quantity_milli: Number(l.restock_quantity_milli),
    line_net_cents: Number(l.line_net_cents),
    line_cost_cents: l.line_cost_cents === null ? null : Number(l.line_cost_cents),
    line_restock_cost_cents:
      l.line_restock_cost_cents === null ? null : Number(l.line_restock_cost_cents),
  }));
  const payments = (
    await rows<Record<string, unknown>>(
      `select p.id, p.paid_on::text, p.kind, p.amount_cents, p.method, d.number as invoice_number,
              d.customer_snapshot ->> 'name' as customer_name
       from public.billing_payments p join public.billing_documents d on d.id = p.invoice_id
       where p.paid_on >= $1 and p.paid_on < $2`,
      [from, to],
    )
  ).map((p) => ({
    ...p,
    amount_cents: Number(p.amount_cents),
  })) as Parameters<typeof buildMonthlyReport>[0]["payments"][number][];
  return buildMonthlyReport({ documents, lines, payments, expenses: [] });
}

const ids = {
  product: "aaaaaaaa-0000-4000-8000-000000000001",
  productNoCost: "aaaaaaaa-0000-4000-8000-000000000002",
  customer: "bbbbbbbb-0000-4000-8000-000000000001",
  invoice: "cccccccc-0000-4000-8000-000000000001",
  credit: "cccccccc-0000-4000-8000-000000000002",
  quote: "cccccccc-0000-4000-8000-000000000003",
  fromQuote: "cccccccc-0000-4000-8000-000000000004",
  noCost: "cccccccc-0000-4000-8000-000000000005",
  pay1: "dddddddd-0000-4000-8000-000000000001",
  pay2: "dddddddd-0000-4000-8000-000000000002",
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_SHIM);
  for (const sql of migrations) await db.exec(sql);
  await db.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.test'), ('${OTHER}', 'autre@example.test');
    insert into public.admins (user_id) values ('${ADMIN}');
  `);
}, 60_000);

describe("parcours de vérification (TVA 0 %)", () => {
  it("refuse d'émettre tant que l'entreprise n'est pas renseignée", async () => {
    await as(admin, async () => {
      await db.query(
        `insert into public.billing_products (id, name, purchase_price_cents, sale_price_cents, vat_rate_bp, stock_tracked)
         values ($1, 'Produit test', 600, 1000, 0, true)`,
        [ids.product],
      );
      await db.query(
        `insert into public.billing_stock_movements (product_id, kind, quantity_milli, moved_on, unit_cost_cents)
         values ($1, 'entry', 20000, '2026-01-02', 600)`,
        [ids.product],
      );
      await db.query(
        `insert into public.billing_customers (id, kind, name, address_line, postal_code, city)
         values ($1, 'company', 'Client Test SARL', '1 rue du Test', '75001', 'Paris')`,
        [ids.customer],
      );
      await saveDraft(
        {
          id: ids.invoice,
          kind: "invoice",
          customer_id: ids.customer,
          issue_date: "2026-01-15",
        },
        [
          {
            product_id: ids.product,
            designation: "Produit test",
            quantity_milli: 10000,
            unit_price_cents: 1000,
            discount_bp: 0,
            vat_rate_bp: 0,
          },
        ],
      );
      await expect(issue(ids.invoice)).rejects.toThrow(/Réglages/);
    });
  });

  it("janvier : facture de 10 unités à 100 €, marge 40 €, stock 10", async () => {
    await as(admin, async () => {
      await db.exec(`update public.billing_settings set legal_name = 'Entreprise Test', address_line = '2 rue X',
        postal_code = '75002', city = 'Paris', siren = '000000000'`);
      expect(await stockOf(ids.product)).toBe(20000);

      const first = await issue(ids.invoice);
      expect(first).toEqual({ issued_number: "F-2026-0001", was_already_issued: false });

      const doc = await one<Record<string, unknown>>(
        "select * from public.billing_documents where id = $1",
        [ids.invoice],
      );
      expect(Number(doc.total_ht_cents)).toBe(10000);
      expect(Number(doc.total_ttc_cents)).toBe(10000);
      expect(Number(doc.total_cost_cents)).toBe(6000);
      expect(doc.cost_complete).toBe(true);
      expect(doc.status).toBe("issued");
      expect((doc.customer_snapshot as { name: string }).name).toBe("Client Test SARL");
      expect(await stockOf(ids.product)).toBe(10000);
    });
  });

  it("un double appui ne crée ni second numéro ni second mouvement de stock", async () => {
    await as(admin, async () => {
      const again = await issue(ids.invoice);
      expect(again).toEqual({ issued_number: "F-2026-0001", was_already_issued: true });
      expect(await stockOf(ids.product)).toBe(10000);
      const moves = await rows(
        "select 1 from public.billing_stock_movements where kind = 'sale'",
      );
      expect(moves).toHaveLength(1);
      const counter = await one<{ last_number: number }>(
        "select last_number from public.billing_counters where kind = 'invoice' and year = 2026",
      );
      expect(counter.last_number).toBe(1);
    });
  });

  it("30 € en janvier puis 70 € en février : facture soldée, encaissements par mois", async () => {
    await as(admin, async () => {
      await db.query(
        `insert into public.billing_payments (id, invoice_id, paid_on, amount_cents, method)
         values ($1, $2, '2026-01-20', 3000, 'virement')`,
        [ids.pay1, ids.invoice],
      );
      await db.query(
        `insert into public.billing_payments (id, invoice_id, paid_on, amount_cents, method)
         values ($1, $2, '2026-02-10', 7000, 'especes')`,
        [ids.pay2, ids.invoice],
      );
      // Même paiement renvoyé (nouvelle tentative réseau) : refusé par la clé.
      await expect(
        db.query(
          `insert into public.billing_payments (id, invoice_id, paid_on, amount_cents, method)
           values ($1, $2, '2026-02-10', 7000, 'especes')`,
          [ids.pay2, ids.invoice],
        ),
      ).rejects.toThrow(/duplicate key|clé dupliquée/);
      // Ce que fait l'application : la nouvelle tentative est ignorée sans erreur.
      const retry = await db.query(
        `insert into public.billing_payments (id, invoice_id, paid_on, amount_cents, method)
         values ($1, $2, '2026-02-10', 7000, 'especes') on conflict (id) do nothing`,
        [ids.pay2, ids.invoice],
      );
      expect(retry.affectedRows).toBe(0);
      // Rien ne reste dû : un centime de plus est refusé.
      await expect(
        db.query(
          `insert into public.billing_payments (id, invoice_id, paid_on, amount_cents, method)
           values (gen_random_uuid(), $1, '2026-02-11', 1, 'especes')`,
          [ids.invoice],
        ),
      ).rejects.toThrow(/reste à payer/);

      const balance = await one<Record<string, string>>(
        "select * from public.billing_invoice_balances where invoice_id = $1",
        [ids.invoice],
      );
      expect(Number(balance.paid_cents)).toBe(10000);
      expect(Number(balance.balance_cents)).toBe(0);

      const january = await report("2026-01");
      expect(january.salesHt).toBe(10000);
      expect(january.cogs).toBe(6000);
      expect(january.grossMargin).toBe(4000);
      expect(january.collected).toBe(3000);
      expect(january.byProduct[0]?.quantity_milli).toBe(10000);

      const february = await report("2026-02");
      expect(february.salesHt).toBe(0);
      expect(february.collected).toBe(7000);
    });
  });

  it("prix d'achat passé à 8 € au catalogue : la marge de janvier reste 40 €", async () => {
    await as(admin, async () => {
      await db.query(
        "update public.billing_products set purchase_price_cents = 800 where id = $1",
        [ids.product],
      );
      const january = await report("2026-01");
      expect(january.grossMargin).toBe(4000);
      expect(january.cogs).toBe(6000);
    });
  });
});

describe("documents émis : figés", () => {
  it("refuse toute modification du contenu, des lignes et la suppression", async () => {
    await as(admin, async () => {
      await expect(
        db.query("update public.billing_documents set total_ht_cents = 1 where id = $1", [
          ids.invoice,
        ]),
      ).rejects.toThrow(/émis/);
      await expect(
        db.query(
          "update public.billing_document_lines set unit_price_cents = 1 where document_id = $1",
          [ids.invoice],
        ),
      ).rejects.toThrow(/émis/);
      await expect(
        db.query("delete from public.billing_documents where id = $1", [ids.invoice]),
      ).rejects.toThrow(/avoir/);
      await expect(
        saveDraft({ id: ids.invoice, kind: "invoice", customer_id: ids.customer }, []),
      ).rejects.toThrow(/déjà émis/);
    });
  });

  it("garde les coordonnées du client telles qu'à l'émission", async () => {
    await as(admin, async () => {
      await db.query("update public.billing_customers set name = 'Nouveau nom' where id = $1", [
        ids.customer,
      ]);
      const doc = await one<{ name: string }>(
        "select customer_snapshot ->> 'name' as name from public.billing_documents where id = $1",
        [ids.invoice],
      );
      expect(doc.name).toBe("Client Test SARL");
      await db.query("update public.billing_customers set name = 'Client Test SARL' where id = $1", [
        ids.customer,
      ]);
    });
  });

  it("refuse une date d'émission future ou antérieure au dernier document", async () => {
    await as(admin, async () => {
      const future = "cccccccc-0000-4000-8000-0000000000f1";
      await saveDraft(
        { id: future, kind: "invoice", customer_id: ids.customer, issue_date: "2099-01-01" },
        [{ designation: "X", quantity_milli: 1000, unit_price_cents: 100, vat_rate_bp: 0 }],
      );
      await expect(issue(future)).rejects.toThrow(/futur/);
      await saveDraft(
        { id: future, kind: "invoice", customer_id: ids.customer, issue_date: "2026-01-10" },
        [{ designation: "X", quantity_milli: 1000, unit_price_cents: 100, vat_rate_bp: 0 }],
      );
      await expect(issue(future)).rejects.toThrow(/15\/01\/2026/);
      await db.query("delete from public.billing_documents where id = $1", [future]);
    });
  });
});

describe("avoirs", () => {
  it("avoir partiel : 2 unités créditées dont 1 revenue en stock", async () => {
    await as(admin, async () => {
      const [line] = await rows<{ id: string }>(
        "select id from public.billing_document_lines where document_id = $1",
        [ids.invoice],
      );
      await saveDraft(
        {
          id: ids.credit,
          kind: "credit_note",
          customer_id: ids.customer,
          source_document_id: ids.invoice,
          issue_date: "2026-02-15",
        },
        [
          {
            product_id: ids.product,
            source_line_id: line!.id,
            designation: "Produit test",
            quantity_milli: 2000,
            restock_quantity_milli: 1000,
            unit_price_cents: 1000,
            vat_rate_bp: 0,
          },
        ],
      );
      expect(await issue(ids.credit)).toEqual({
        issued_number: "A-2026-0001",
        was_already_issued: false,
      });
      // Retour physique : +1 en stock ; une nouvelle tentative ne le recompte pas.
      expect(await stockOf(ids.product)).toBe(11000);
      await issue(ids.credit);
      expect(await stockOf(ids.product)).toBe(11000);

      const credit = await one<Record<string, string>>(
        "select total_ttc_cents, total_restock_cost_cents from public.billing_documents where id = $1",
        [ids.credit],
      );
      expect(Number(credit.total_ttc_cents)).toBe(2000);
      // Coût repris de la vente (6 €), pas du catalogue (8 €).
      expect(Number(credit.total_restock_cost_cents)).toBe(600);

      // Facture payée puis créditée de 20 € : trop-perçu de 20 €.
      const balance = await one<Record<string, string>>(
        "select balance_cents from public.billing_invoice_balances where invoice_id = $1",
        [ids.invoice],
      );
      expect(Number(balance.balance_cents)).toBe(-2000);

      // Février : ventes −20 €, coût −6 € (1 unité revenue), marge −14 €.
      const february = await report("2026-02");
      expect(february.salesHt).toBe(-2000);
      expect(february.cogs).toBe(-600);
      expect(february.grossMargin).toBe(-1400);
      expect(february.byProduct[0]?.quantity_milli).toBe(-1000);
    });
  });

  it("refuse de créditer plus que la quantité facturée", async () => {
    await as(admin, async () => {
      const [line] = await rows<{ id: string }>(
        "select id from public.billing_document_lines where document_id = $1",
        [ids.invoice],
      );
      const over = "cccccccc-0000-4000-8000-0000000000f2";
      await saveDraft(
        {
          id: over,
          kind: "credit_note",
          customer_id: ids.customer,
          source_document_id: ids.invoice,
          issue_date: "2026-02-16",
        },
        [
          {
            product_id: ids.product,
            source_line_id: line!.id,
            designation: "Produit test",
            quantity_milli: 9000,
            unit_price_cents: 1000,
            vat_rate_bp: 0,
          },
        ],
      );
      await expect(issue(over)).rejects.toThrow(/quantité créditée/);
      await db.query("delete from public.billing_documents where id = $1", [over]);
    });
  });
});

describe("devis et coûts inconnus", () => {
  it("transforme un devis en facture et le marque facturé", async () => {
    await as(admin, async () => {
      const line = {
        product_id: ids.product,
        designation: "Produit test",
        quantity_milli: 3000,
        unit_price_cents: 1200,
        discount_bp: 1000,
        vat_rate_bp: 0,
      };
      await saveDraft(
        { id: ids.quote, kind: "quote", customer_id: ids.customer, issue_date: "2026-03-01" },
        [line],
      );
      expect((await issue(ids.quote)).issued_number).toBe("D-2026-0001");
      await saveDraft(
        {
          id: ids.fromQuote,
          kind: "invoice",
          customer_id: ids.customer,
          source_document_id: ids.quote,
          issue_date: "2026-03-02",
        },
        [line],
      );
      expect((await issue(ids.fromQuote)).issued_number).toBe("F-2026-0002");
      const quote = await one<{ status: string }>(
        "select status from public.billing_documents where id = $1",
        [ids.quote],
      );
      expect(quote.status).toBe("converted");
      const invoice = await one<Record<string, string>>(
        "select total_ht_cents, total_cost_cents from public.billing_documents where id = $1",
        [ids.fromQuote],
      );
      // 3 × 12 € − 10 % = 32,40 € ; coût au prix d'achat actuel (8 €).
      expect(Number(invoice.total_ht_cents)).toBe(3240);
      expect(Number(invoice.total_cost_cents)).toBe(2400);
    });
  });

  it("coût inconnu : marge incomplète, puis complétée sans toucher au document client", async () => {
    await as(admin, async () => {
      await db.query(
        `insert into public.billing_products (id, name, sale_price_cents, vat_rate_bp)
         values ($1, 'Sans coût', 500, 0)`,
        [ids.productNoCost],
      );
      await saveDraft(
        { id: ids.noCost, kind: "invoice", customer_id: ids.customer, issue_date: "2026-03-05" },
        [
          {
            product_id: ids.productNoCost,
            designation: "Sans coût",
            quantity_milli: 2000,
            unit_price_cents: 500,
            vat_rate_bp: 0,
          },
        ],
      );
      await issue(ids.noCost);
      const before = await one<Record<string, unknown>>(
        "select cost_complete, total_ht_cents from public.billing_documents where id = $1",
        [ids.noCost],
      );
      expect(before.cost_complete).toBe(false);
      expect((await report("2026-03")).costComplete).toBe(false);

      const [line] = await rows<{ id: string }>(
        "select id from public.billing_document_lines where document_id = $1",
        [ids.noCost],
      );
      await db.query("select public.billing_complete_line_cost($1, 0)", [line!.id]);
      const after = await one<Record<string, unknown>>(
        "select cost_complete, total_cost_cents, total_ht_cents from public.billing_documents where id = $1",
        [ids.noCost],
      );
      // Coût nul (et non inconnu) : marge complète.
      expect(after.cost_complete).toBe(true);
      expect(Number(after.total_cost_cents)).toBe(0);
      expect(after.total_ht_cents).toEqual(before.total_ht_cents);
      // Un coût déjà renseigné ne se modifie pas.
      await expect(
        db.query("select public.billing_complete_line_cost($1, 100)", [line!.id]),
      ).rejects.toThrow(/déjà renseigné/);
    });
  });

  it("franchise de TVA : refuse une ligne à 20 %", async () => {
    await as(admin, async () => {
      await db.exec("update public.billing_settings set vat_regime = 'franchise'");
      const vat = "cccccccc-0000-4000-8000-0000000000f3";
      await saveDraft(
        { id: vat, kind: "invoice", customer_id: ids.customer, issue_date: "2026-03-06" },
        [{ designation: "X", quantity_milli: 1000, unit_price_cents: 100, vat_rate_bp: 2000 }],
      );
      await expect(issue(vat)).rejects.toThrow(/franchise/);
      await db.query("delete from public.billing_documents where id = $1", [vat]);
      await db.exec("update public.billing_settings set vat_regime = 'normal'");
    });
  });
});

describe("corriger ou annuler une facture émise", () => {
  it("avoir total du restant (stock rétabli, solde à zéro), puis facture corrigée au numéro suivant", async () => {
    await as(admin, async () => {
      const wrong = "cccccccc-0000-4000-8000-000000000010";
      const partial = "cccccccc-0000-4000-8000-000000000011";
      const cancel = "cccccccc-0000-4000-8000-000000000012";
      const fixed = "cccccccc-0000-4000-8000-000000000013";
      const stockBefore = await stockOf(ids.product);

      await saveDraft({ id: wrong, kind: "invoice", customer_id: ids.customer, issue_date: "2026-03-10" }, [
        { product_id: ids.product, designation: "Produit test", quantity_milli: 3000, unit_price_cents: 1000, vat_rate_bp: 0 },
        { designation: "Livraison", quantity_milli: 1000, unit_price_cents: 500, vat_rate_bp: 0 },
      ]);
      const { issued_number: wrongNumber } = await issue(wrong);
      expect(await stockOf(ids.product)).toBe(stockBefore - 3000);

      const sourceLines = (
        await rows<{ id: string; product_id: string | null; designation: string; quantity_milli: string; unit_price_cents: string }>(
          "select id, product_id, designation, quantity_milli, unit_price_cents from public.billing_document_lines where document_id = $1 order by position",
          [wrong],
        )
      ).map((l) => ({ ...l, quantity_milli: Number(l.quantity_milli), unit_price_cents: Number(l.unit_price_cents) }));
      const creditDraft = async (id: string, lines: ReturnType<typeof remainingCreditLines>) => {
        const byId = new Map(sourceLines.map((l) => [l.id, l]));
        await saveDraft(
          { id, kind: "credit_note", customer_id: ids.customer, source_document_id: wrong, issue_date: "2026-03-10" },
          lines.map((l) => ({ ...l, product_id: byId.get(l.source_line_id)!.product_id, designation: byId.get(l.source_line_id)!.designation, vat_rate_bp: 0 })),
        );
        return issue(id);
      };

      // Un premier avoir partiel (1 unité, sans retour) : l'annulation ne reprend que le reste.
      await creditDraft(partial, [{ source_line_id: sourceLines[0]!.id, quantity_milli: 1000, restock_quantity_milli: 0, unit_price_cents: 1000 }]);
      const credited = new Map(
        (
          await rows<{ source_line_id: string; quantity_milli: string }>(
            `select l.source_line_id, sum(l.quantity_milli)::text as quantity_milli
             from public.billing_document_lines l join public.billing_documents d on d.id = l.document_id
             where d.source_document_id = $1 and d.kind = 'credit_note' and d.status = 'issued'
             group by l.source_line_id`,
            [wrong],
          )
        ).map((r) => [r.source_line_id, Number(r.quantity_milli)]),
      );
      const remaining = remainingCreditLines(sourceLines, credited, true);
      expect(remaining.map((l) => [l.quantity_milli, l.restock_quantity_milli])).toEqual([
        [2000, 2000],
        [1000, 0],
      ]);
      await creditDraft(cancel, remaining);

      const balance = await one<Record<string, string>>(
        "select total_ttc_cents, credited_cents, paid_cents, balance_cents from public.billing_invoice_balances where invoice_id = $1",
        [wrong],
      );
      expect(Number(balance.credited_cents)).toBe(Number(balance.total_ttc_cents));
      expect(Number(balance.balance_cents)).toBe(0);
      // 1 unité restée chez le client (avoir partiel sans retour), 2 revenues.
      expect(await stockOf(ids.product)).toBe(stockBefore - 1000);
      expect(remainingCreditLines(sourceLines, new Map([[sourceLines[0]!.id, 3000], [sourceLines[1]!.id, 1000]]), true)).toEqual([]);

      // La facture corrigée prend le numéro suivant ; l'erronée reste, annulée.
      await saveDraft(
        { id: fixed, kind: "invoice", customer_id: ids.customer, issue_date: "2026-03-10", notes: `Annule et remplace la facture ${wrongNumber}.` },
        [{ product_id: ids.product, designation: "Produit test", quantity_milli: 2000, unit_price_cents: 1000, vat_rate_bp: 0 }],
      );
      const { issued_number: fixedNumber } = await issue(fixed);
      expect(fixedNumber > wrongNumber).toBe(true);
      expect(await stockOf(ids.product)).toBe(stockBefore - 3000);
      const original = await one<{ status: string; number: string }>(
        "select status, number from public.billing_documents where id = $1",
        [wrong],
      );
      expect(original).toEqual({ status: "issued", number: wrongNumber });
    });
  });
});

describe("droits d'accès", () => {
  it("un compte non administrateur ne voit ni ne modifie rien", async () => {
    await as(other, async () => {
      expect(await rows("select * from public.billing_documents")).toHaveLength(0);
      expect(await rows("select * from public.billing_document_lines")).toHaveLength(0);
      expect(await rows("select * from public.billing_products")).toHaveLength(0);
      expect(await rows("select * from public.billing_invoice_balances")).toHaveLength(0);
      await expect(issue(ids.invoice)).rejects.toThrow(/Accès refusé/);
      await expect(
        db.query(
          "insert into public.billing_customers (name) values ('Intrus')",
        ),
      ).rejects.toThrow(/row-level security/);
      const updated = await db.query(
        "update public.billing_products set purchase_price_cents = 1",
      );
      expect(updated.affectedRows).toBe(0);
    });
  });

  it("un visiteur anonyme n'a aucun droit", async () => {
    await as("anon", async () => {
      await expect(rows("select * from public.billing_documents")).rejects.toThrow(
        /permission denied/,
      );
      await expect(rows("select * from public.billing_products")).rejects.toThrow(
        /permission denied/,
      );
      await expect(rows("select * from public.billing_product_stock")).rejects.toThrow(
        /permission denied/,
      );
      await expect(issue(ids.invoice)).rejects.toThrow(/permission denied/);
    });
  });

  it("justificatifs : bucket privé réservé aux administrateurs", async () => {
    const bucket = await one<{ public: boolean }>(
      "select public from storage.buckets where id = 'billing-receipts'",
    );
    expect(bucket.public).toBe(false);
    await as(admin, async () => {
      await db.query(
        "insert into storage.objects (bucket_id, name) values ('billing-receipts', 'x/recu.jpg')",
      );
      expect(
        await rows("select 1 from storage.objects where bucket_id = 'billing-receipts'"),
      ).toHaveLength(1);
    });
    for (const role of [other, "anon"] as const) {
      await as(role, async () => {
        expect(
          await rows("select 1 from storage.objects where bucket_id = 'billing-receipts'"),
        ).toHaveLength(0);
        await expect(
          db.query(
            "insert into storage.objects (bucket_id, name) values ('billing-receipts', 'y.jpg')",
          ),
        ).rejects.toThrow(/row-level security/);
      });
    }
  });
});
