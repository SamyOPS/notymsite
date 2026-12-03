-- Facturation et suivi de marge (espace privé /facturation).
--
-- Principes :
-- - Tout est réservé aux administrateurs (table admins) : RLS sur chaque
--   table, aucun accès anonyme. Les coûts d'achat et les marges ne sortent
--   jamais de ces tables ; le PDF client n'en contient aucun.
-- - Montants en centimes (bigint), quantités en millièmes (bigint), taux en
--   points de base (2000 = 20 %). Arrondi unique par ligne, au centime le plus
--   proche (demi-centime arrondi à l'unité supérieure), identique en SQL et en
--   TypeScript (lib/billing/compute.ts).
-- - Un document émis est figé : numéro, lignes, prix, coûts, taux et copies
--   des coordonnées client et entreprise ne changent plus (déclencheurs).
-- - L'émission est atomique et idempotente (billing_issue_document) : un
--   double appui ou une nouvelle tentative ne crée ni second numéro ni second
--   mouvement de stock.

-- ---------------------------------------------------------------------------
-- Réglages de l'entreprise (une seule ligne, à compléter dans l'application)
-- ---------------------------------------------------------------------------

create table public.billing_settings (
  id smallint primary key default 1 check (id = 1),
  legal_name text not null default '' check (char_length(legal_name) <= 200),
  trade_name text not null default '' check (char_length(trade_name) <= 200),
  legal_form text not null default '' check (char_length(legal_form) <= 100),
  share_capital text not null default '' check (char_length(share_capital) <= 50),
  address_line text not null default '' check (char_length(address_line) <= 200),
  postal_code text not null default '' check (char_length(postal_code) <= 20),
  city text not null default '' check (char_length(city) <= 100),
  country text not null default 'France' check (char_length(country) <= 100),
  siren text not null default '' check (char_length(siren) <= 20),
  siret text not null default '' check (char_length(siret) <= 20),
  rcs text not null default '' check (char_length(rcs) <= 100),
  vat_number text not null default '' check (char_length(vat_number) <= 30),
  email text not null default '' check (char_length(email) <= 200),
  phone text not null default '' check (char_length(phone) <= 50),
  iban text not null default '' check (char_length(iban) <= 50),
  bic text not null default '' check (char_length(bic) <= 20),
  -- normal : TVA facturée ; franchise : « TVA non applicable, art. 293 B du CGI »
  vat_regime text not null default 'normal' check (vat_regime in ('normal', 'franchise')),
  default_vat_rate_bp integer not null default 2000 check (default_vat_rate_bp between 0 and 10000),
  -- Option pour le paiement de la TVA d'après les débits (mention obligatoire si exercée).
  vat_on_debits boolean not null default false,
  -- Nature des opérations (mention exigée avec la facturation électronique).
  operation_category text not null default 'goods'
    check (operation_category in ('goods', 'services', 'mixed')),
  payment_terms_days integer not null default 30 check (payment_terms_days between 0 and 365),
  payment_terms_text text not null default '' check (char_length(payment_terms_text) <= 500),
  quote_validity_days integer not null default 30 check (quote_validity_days between 1 and 365),
  -- Mentions légales usuelles, modifiables.
  late_penalty_text text not null default
    'En cas de retard de paiement, des pénalités sont exigibles au taux de trois fois le taux d''intérêt légal.'
    check (char_length(late_penalty_text) <= 500),
  -- Imprimée pour les clients professionnels uniquement.
  recovery_fee_text text not null default
    'Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 €.'
    check (char_length(recovery_fee_text) <= 300),
  early_payment_text text not null default 'Pas d''escompte pour paiement anticipé.'
    check (char_length(early_payment_text) <= 300),
  invoice_footer text not null default '' check (char_length(invoice_footer) <= 1000),
  updated_at timestamptz not null default now()
);

insert into public.billing_settings (id) values (1);

-- ---------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------

create table public.billing_customers (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'company' check (kind in ('company', 'individual')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  contact_name text not null default '' check (char_length(contact_name) <= 200),
  email text not null default '' check (char_length(email) <= 200),
  phone text not null default '' check (char_length(phone) <= 50),
  address_line text not null default '' check (char_length(address_line) <= 200),
  postal_code text not null default '' check (char_length(postal_code) <= 20),
  city text not null default '' check (char_length(city) <= 100),
  country text not null default 'France' check (char_length(country) <= 100),
  siren text not null default '' check (char_length(siren) <= 20),
  vat_number text not null default '' check (char_length(vat_number) <= 30),
  notes text not null default '' check (char_length(notes) <= 2000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index billing_customers_name_idx on public.billing_customers (lower(name));

-- ---------------------------------------------------------------------------
-- Produits (privés : prix d'achat inclus) et stock
-- ---------------------------------------------------------------------------

create table public.billing_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  reference text not null default '' check (char_length(reference) <= 60),
  unit text not null default '' check (char_length(unit) <= 30),
  -- null = coût inconnu (la marge sera signalée incomplète) ; 0 = coût nul.
  purchase_price_cents bigint check (purchase_price_cents >= 0),
  sale_price_cents bigint not null check (sale_price_cents >= 0),
  vat_rate_bp integer not null check (vat_rate_bp between 0 and 10000),
  stock_tracked boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index billing_products_reference_key
  on public.billing_products (lower(reference)) where reference <> '';
create index billing_products_name_idx on public.billing_products (lower(name));

-- ---------------------------------------------------------------------------
-- Devis, factures et avoirs
-- ---------------------------------------------------------------------------

create table public.billing_documents (
  -- Identifiant fourni par l'application à la création du brouillon :
  -- un double envoi ne crée pas deux brouillons.
  id uuid primary key,
  kind text not null check (kind in ('quote', 'invoice', 'credit_note')),
  -- quote : draft → issued → accepted | declined → converted
  -- invoice, credit_note : draft → issued
  status text not null default 'draft'
    check (status in ('draft', 'issued', 'accepted', 'declined', 'converted')),
  number text unique,
  customer_id uuid references public.billing_customers (id) on delete restrict,
  -- Devis d'origine (facture), facture d'origine (avoir), commande dupliquée.
  source_document_id uuid references public.billing_documents (id) on delete restrict,
  issue_date date not null default ((now() at time zone 'Europe/Paris')::date),
  sale_date date,
  due_date date,
  payment_terms_text text not null default '' check (char_length(payment_terms_text) <= 500),
  notes text not null default '' check (char_length(notes) <= 2000),
  -- Totaux recalculés par private.billing_refresh_totals (jamais saisis).
  total_ht_cents bigint not null default 0,
  total_vat_cents bigint not null default 0,
  total_ttc_cents bigint not null default 0,
  vat_breakdown jsonb not null default '[]',
  total_cost_cents bigint not null default 0,
  cost_complete boolean not null default true,
  total_restock_cost_cents bigint not null default 0,
  -- Copies figées à l'émission.
  customer_snapshot jsonb,
  company_snapshot jsonb,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'draft' or number is not null),
  check (kind = 'quote' or status in ('draft', 'issued')),
  check (kind <> 'credit_note' or source_document_id is not null)
);

create index billing_documents_kind_date_idx
  on public.billing_documents (kind, status, issue_date desc);
create index billing_documents_customer_idx on public.billing_documents (customer_id);
create index billing_documents_source_idx on public.billing_documents (source_document_id);

create table public.billing_document_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.billing_documents (id) on delete cascade,
  position integer not null,
  -- Un produit déjà facturé ne se supprime pas : on l'archive.
  product_id uuid references public.billing_products (id) on delete restrict,
  designation text not null check (char_length(btrim(designation)) between 1 and 500),
  reference text not null default '' check (char_length(reference) <= 60),
  unit text not null default '' check (char_length(unit) <= 30),
  quantity_milli bigint not null check (quantity_milli > 0 and quantity_milli <= 1000000000000),
  unit_price_cents bigint not null check (unit_price_cents >= 0 and unit_price_cents <= 100000000000),
  discount_bp integer not null default 0 check (discount_bp between 0 and 10000),
  vat_rate_bp integer not null check (vat_rate_bp between 0 and 10000),
  -- Coût d'achat unitaire figé à l'émission ; null = inconnu.
  unit_cost_cents bigint check (unit_cost_cents >= 0),
  -- Avoirs : quantité réellement retournée en stock (distincte du crédit).
  restock_quantity_milli bigint not null default 0
    check (restock_quantity_milli >= 0 and restock_quantity_milli <= quantity_milli),
  source_line_id uuid references public.billing_document_lines (id) on delete set null,
  -- Un seul arrondi par ligne : qté × PU × (1 − remise), au centime.
  line_net_cents bigint generated always as (
    round((quantity_milli::numeric * unit_price_cents * (10000 - discount_bp)) / 10000000)::bigint
  ) stored,
  line_cost_cents bigint generated always as (
    case when unit_cost_cents is null then null
      else round((quantity_milli::numeric * unit_cost_cents) / 1000)::bigint end
  ) stored,
  line_restock_cost_cents bigint generated always as (
    case when unit_cost_cents is null then null
      else round((restock_quantity_milli::numeric * unit_cost_cents) / 1000)::bigint end
  ) stored
);

create index billing_document_lines_document_idx
  on public.billing_document_lines (document_id, position);
create index billing_document_lines_product_idx on public.billing_document_lines (product_id);
create index billing_document_lines_source_idx on public.billing_document_lines (source_line_id);

-- ---------------------------------------------------------------------------
-- Paiements, dépenses, mouvements de stock, numérotation
-- ---------------------------------------------------------------------------

create table public.billing_payments (
  -- Identifiant fourni par l'application : un double envoi n'enregistre
  -- pas deux fois le même versement.
  id uuid primary key,
  invoice_id uuid not null references public.billing_documents (id) on delete restrict,
  -- payment : encaissement ; refund : remboursement au client (trop-perçu, avoir)
  kind text not null default 'payment' check (kind in ('payment', 'refund')),
  paid_on date not null,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  method text not null check (method in ('virement', 'especes', 'cheque', 'carte', 'prelevement', 'autre')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index billing_payments_invoice_idx on public.billing_payments (invoice_id);
create index billing_payments_date_idx on public.billing_payments (paid_on);

create table public.billing_expenses (
  id uuid primary key,
  spent_on date not null,
  -- Dépenses d'exploitation uniquement : les achats de marchandises revendues
  -- sont comptés dans le coût des produits vendus (pas ici).
  category text not null check (category in (
    'loyer', 'transport', 'carburant', 'assurance', 'telecom', 'fournitures',
    'emballages', 'entretien', 'frais_bancaires', 'publicite', 'honoraires',
    'impots_taxes', 'autre'
  )),
  label text not null default '' check (char_length(label) <= 200),
  -- Montant payé (TTC) et TVA récupérable qu'il contient (0 en franchise de
  -- TVA ou sans facture) : la charge retenue est amount_cents − vat_cents.
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  vat_cents bigint not null default 0 check (vat_cents >= 0 and vat_cents < amount_cents),
  receipt_path text check (char_length(receipt_path) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index billing_expenses_date_idx on public.billing_expenses (spent_on);

create table public.billing_stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.billing_products (id) on delete restrict,
  -- entry : entrée (achat, réception) ; sale : vente (facture) ;
  -- return : retour physique (avoir) ; adjustment : correction d'inventaire
  kind text not null check (kind in ('entry', 'sale', 'return', 'adjustment')),
  quantity_milli bigint not null check (quantity_milli <> 0),
  moved_on date not null,
  unit_cost_cents bigint check (unit_cost_cents >= 0),
  document_line_id uuid references public.billing_document_lines (id) on delete restrict,
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  -- Une ligne de facture ou d'avoir ne bouge le stock qu'une fois.
  unique (document_line_id, kind),
  check (kind in ('entry', 'adjustment') or document_line_id is not null)
);

create index billing_stock_movements_product_idx
  on public.billing_stock_movements (product_id, moved_on desc);

create table public.billing_counters (
  kind text not null check (kind in ('quote', 'invoice', 'credit_note')),
  year integer not null,
  last_number integer not null default 0,
  primary key (kind, year)
);

-- ---------------------------------------------------------------------------
-- Vues (droits de l'utilisateur appliqués : security_invoker)
-- ---------------------------------------------------------------------------

create view public.billing_product_stock with (security_invoker = true) as
select product_id, sum(quantity_milli)::bigint as stock_milli
from public.billing_stock_movements
group by product_id;

create view public.billing_invoice_balances with (security_invoker = true) as
select
  d.id as invoice_id,
  d.total_ttc_cents,
  coalesce((
    select sum(c.total_ttc_cents) from public.billing_documents c
    where c.kind = 'credit_note' and c.status = 'issued' and c.source_document_id = d.id
  ), 0)::bigint as credited_cents,
  coalesce((
    select sum(case when p.kind = 'payment' then p.amount_cents else -p.amount_cents end)
    from public.billing_payments p where p.invoice_id = d.id
  ), 0)::bigint as paid_cents,
  (d.total_ttc_cents
    - coalesce((
      select sum(c.total_ttc_cents) from public.billing_documents c
      where c.kind = 'credit_note' and c.status = 'issued' and c.source_document_id = d.id
    ), 0)
    - coalesce((
      select sum(case when p.kind = 'payment' then p.amount_cents else -p.amount_cents end)
      from public.billing_payments p where p.invoice_id = d.id
    ), 0))::bigint as balance_cents
from public.billing_documents d
where d.kind = 'invoice' and d.status = 'issued';

-- ---------------------------------------------------------------------------
-- Calcul des totaux (source de vérité des montants enregistrés)
-- ---------------------------------------------------------------------------

create function private.billing_refresh_totals(p_document_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_kind text;
begin
  select kind into v_kind from public.billing_documents where id = p_document_id;

  with lines as (
    select * from public.billing_document_lines where document_id = p_document_id
  ),
  rates as (
    select vat_rate_bp, sum(line_net_cents)::bigint as base
    from lines group by vat_rate_bp
  ),
  vat as (
    select vat_rate_bp, base,
      round(base::numeric * vat_rate_bp / 10000)::bigint as amount
    from rates
  )
  update public.billing_documents d set
    total_ht_cents = coalesce((select sum(line_net_cents) from lines), 0),
    total_vat_cents = coalesce((select sum(amount) from vat), 0),
    total_ttc_cents = coalesce((select sum(line_net_cents) from lines), 0)
      + coalesce((select sum(amount) from vat), 0),
    vat_breakdown = coalesce((
      select jsonb_agg(
        jsonb_build_object('rate_bp', vat_rate_bp, 'base_cents', base, 'vat_cents', amount)
        order by vat_rate_bp
      ) from vat
    ), '[]'::jsonb),
    total_cost_cents = coalesce((select sum(line_cost_cents) from lines), 0),
    -- Avoir : seul le coût des marchandises revenues en stock compte.
    cost_complete = not exists (
      select 1 from lines
      where unit_cost_cents is null
        and (v_kind <> 'credit_note' or restock_quantity_milli > 0)
    ),
    total_restock_cost_cents = coalesce((select sum(line_restock_cost_cents) from lines), 0)
  where d.id = p_document_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Documents émis : immuables
-- ---------------------------------------------------------------------------

create function private.billing_guard_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Un document émis ne peut pas être supprimé. Établissez un avoir.'
        using errcode = 'check_violation';
    end if;
    return old;
  end if;

  if old.status = 'draft' then
    -- L'émission (draft → issued) passe par billing_issue_document.
    return new;
  end if;

  -- Après émission, seul le statut d'un devis peut évoluer, ainsi que les
  -- coûts privés quand un coût inconnu est complété (billing_complete_line_cost).
  -- Rien de ce qui figure sur le document du client ne change.
  if (to_jsonb(new) - 'status' - 'updated_at' - 'total_cost_cents' - 'cost_complete'
        - 'total_restock_cost_cents')
     <> (to_jsonb(old) - 'status' - 'updated_at' - 'total_cost_cents' - 'cost_complete'
        - 'total_restock_cost_cents') then
    raise exception 'Ce document est émis : il ne peut plus être modifié.'
      using errcode = 'check_violation';
  end if;
  if new.status <> old.status and not (
    old.kind = 'quote' and (
      (old.status = 'issued' and new.status in ('accepted', 'declined', 'converted'))
      or (old.status in ('accepted', 'declined') and new.status in ('issued', 'accepted', 'declined', 'converted'))
    )
  ) then
    raise exception 'Changement de statut impossible.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger billing_documents_guard
  before update or delete on public.billing_documents
  for each row execute function private.billing_guard_document();

create function private.billing_guard_lines()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status from public.billing_documents
  where id = coalesce(new.document_id, old.document_id);
  -- Seule exception après émission : compléter un coût d'achat inconnu
  -- (donnée privée, absente du document du client).
  if tg_op = 'UPDATE' and v_status is not null and v_status <> 'draft'
     and old.unit_cost_cents is null and new.unit_cost_cents is not null
     and (to_jsonb(new) - 'unit_cost_cents' - 'line_net_cents' - 'line_cost_cents' - 'line_restock_cost_cents')
       = (to_jsonb(old) - 'unit_cost_cents' - 'line_net_cents' - 'line_cost_cents' - 'line_restock_cost_cents') then
    return new;
  end if;
  -- Document en cours de suppression (cascade d'un brouillon) : rien à protéger.
  if v_status is not null and v_status <> 'draft' then
    raise exception 'Les lignes d''un document émis ne peuvent plus être modifiées.'
      using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger billing_document_lines_guard
  before insert or update or delete on public.billing_document_lines
  for each row execute function private.billing_guard_lines();

-- Un paiement porte toujours sur une facture émise, sans dépasser ce qui
-- reste dû ; un remboursement ne dépasse pas ce qui a été encaissé.
create function private.billing_guard_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_balance bigint;
  v_paid bigint;
begin
  -- Nouvelle tentative du même paiement (même identifiant) : c'est la clé
  -- primaire qui tranche (« on conflict do nothing » côté application).
  if tg_op = 'INSERT' and exists (select 1 from public.billing_payments where id = new.id) then
    return new;
  end if;

  -- Verrou sur la facture : deux paiements simultanés sont vérifiés l'un après l'autre.
  perform 1 from public.billing_documents
  where id = new.invoice_id and kind = 'invoice' and status = 'issued'
  for update;
  if not found then
    raise exception 'Un paiement doit porter sur une facture émise.'
      using errcode = 'check_violation';
  end if;

  select b.balance_cents, b.paid_cents into v_balance, v_paid
  from public.billing_invoice_balances b where b.invoice_id = new.invoice_id;
  if tg_op = 'UPDATE' then
    -- Le paiement modifié ne compte plus dans les montants actuels.
    v_balance := v_balance + case when old.kind = 'payment' then old.amount_cents else -old.amount_cents end;
    v_paid := v_paid - case when old.kind = 'payment' then old.amount_cents else -old.amount_cents end;
  end if;

  if new.kind = 'payment' and new.amount_cents > v_balance then
    raise exception 'Le montant dépasse le reste à payer de la facture.'
      using errcode = 'check_violation';
  end if;
  if new.kind = 'refund' and new.amount_cents > v_paid then
    raise exception 'Le remboursement dépasse le montant encaissé sur cette facture.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger billing_payments_guard
  before insert or update on public.billing_payments
  for each row execute function private.billing_guard_payment();

create trigger billing_settings_updated_at before update on public.billing_settings
  for each row execute function private.set_updated_at();
create trigger billing_customers_updated_at before update on public.billing_customers
  for each row execute function private.set_updated_at();
create trigger billing_products_updated_at before update on public.billing_products
  for each row execute function private.set_updated_at();
create trigger billing_documents_updated_at before update on public.billing_documents
  for each row execute function private.set_updated_at();
create trigger billing_expenses_updated_at before update on public.billing_expenses
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Enregistrement d'un brouillon (document + lignes en une transaction)
-- ---------------------------------------------------------------------------

create function public.billing_save_draft(p_document jsonb, p_lines jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := (p_document ->> 'id')::uuid;
  v_status text;
begin
  if not private.is_admin() then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;

  select status into v_status from public.billing_documents where id = v_id for update;

  if v_status is null then
    insert into public.billing_documents (
      id, kind, customer_id, source_document_id, issue_date, sale_date,
      due_date, payment_terms_text, notes
    ) values (
      v_id,
      p_document ->> 'kind',
      nullif(p_document ->> 'customer_id', '')::uuid,
      nullif(p_document ->> 'source_document_id', '')::uuid,
      coalesce(nullif(p_document ->> 'issue_date', '')::date, (now() at time zone 'Europe/Paris')::date),
      nullif(p_document ->> 'sale_date', '')::date,
      nullif(p_document ->> 'due_date', '')::date,
      coalesce(p_document ->> 'payment_terms_text', ''),
      coalesce(p_document ->> 'notes', '')
    );
  elsif v_status <> 'draft' then
    raise exception 'Ce document est déjà émis : il ne peut plus être modifié.'
      using errcode = 'check_violation';
  else
    update public.billing_documents set
      -- Un brouillon peut passer de devis à facture et inversement.
      kind = case
        when kind <> 'credit_note' and p_document ->> 'kind' in ('invoice', 'quote')
          then p_document ->> 'kind' else kind end,
      customer_id = nullif(p_document ->> 'customer_id', '')::uuid,
      issue_date = coalesce(nullif(p_document ->> 'issue_date', '')::date, issue_date),
      sale_date = nullif(p_document ->> 'sale_date', '')::date,
      due_date = nullif(p_document ->> 'due_date', '')::date,
      payment_terms_text = coalesce(p_document ->> 'payment_terms_text', ''),
      notes = coalesce(p_document ->> 'notes', '')
    where id = v_id;
  end if;

  delete from public.billing_document_lines where document_id = v_id;

  insert into public.billing_document_lines (
    document_id, position, product_id, designation, reference, unit,
    quantity_milli, unit_price_cents, discount_bp, vat_rate_bp,
    unit_cost_cents, restock_quantity_milli, source_line_id
  )
  select
    v_id,
    t.ordinality::integer,
    nullif(t.line ->> 'product_id', '')::uuid,
    t.line ->> 'designation',
    coalesce(t.line ->> 'reference', ''),
    coalesce(t.line ->> 'unit', ''),
    (t.line ->> 'quantity_milli')::bigint,
    (t.line ->> 'unit_price_cents')::bigint,
    coalesce((t.line ->> 'discount_bp')::integer, 0),
    (t.line ->> 'vat_rate_bp')::integer,
    nullif(t.line ->> 'unit_cost_cents', '')::bigint,
    coalesce((t.line ->> 'restock_quantity_milli')::bigint, 0),
    nullif(t.line ->> 'source_line_id', '')::uuid
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as t(line, ordinality);

  perform private.billing_refresh_totals(v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Émission (numéro, copies figées, coûts, stock) : atomique et idempotente
-- ---------------------------------------------------------------------------

create function public.billing_issue_document(p_document_id uuid)
returns table (issued_number text, was_already_issued boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_doc public.billing_documents%rowtype;
  v_settings public.billing_settings%rowtype;
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_last date;
  v_year integer;
  v_seq integer;
  v_number text;
begin
  if not private.is_admin() then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;

  -- Verrou : un second appel simultané attend puis voit le document émis.
  select * into v_doc from public.billing_documents where id = p_document_id for update;
  if not found then
    raise exception 'Document introuvable.' using errcode = 'P0002';
  end if;
  if v_doc.status <> 'draft' then
    return query select v_doc.number, true;
    return;
  end if;

  if v_doc.customer_id is null then
    raise exception 'Choisissez un client.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.billing_document_lines where document_id = p_document_id) then
    raise exception 'Ajoutez au moins une ligne.' using errcode = 'check_violation';
  end if;

  select * into v_settings from public.billing_settings where id = 1;
  if v_settings.legal_name = '' or v_settings.address_line = '' or v_settings.postal_code = ''
     or v_settings.city = '' or (v_settings.siren = '' and v_settings.siret = '') then
    raise exception 'Complétez les informations de l''entreprise (Réglages) avant d''émettre un document.'
      using errcode = 'check_violation';
  end if;
  if v_settings.vat_regime = 'franchise' and exists (
    select 1 from public.billing_document_lines where document_id = p_document_id and vat_rate_bp > 0
  ) then
    raise exception 'En franchise de TVA, toutes les lignes doivent être à 0 %%.'
      using errcode = 'check_violation';
  end if;

  if v_doc.issue_date > v_today then
    raise exception 'La date d''émission ne peut pas être dans le futur.' using errcode = 'check_violation';
  end if;
  -- Numérotation chronologique : pas de document antidaté avant le dernier émis.
  select max(issue_date) into v_last from public.billing_documents
  where kind = v_doc.kind and status <> 'draft';
  if v_last is not null and v_doc.issue_date < v_last then
    raise exception 'La date d''émission doit être le % ou après (date du dernier document émis).',
      to_char(v_last, 'DD/MM/YYYY') using errcode = 'check_violation';
  end if;

  if v_doc.kind = 'credit_note' then
    if not exists (
      select 1 from public.billing_documents
      where id = v_doc.source_document_id and kind = 'invoice' and status = 'issued'
        and customer_id = v_doc.customer_id
    ) then
      raise exception 'Un avoir doit porter sur une facture émise du même client.'
        using errcode = 'check_violation';
    end if;
    if exists (
      select 1 from public.billing_document_lines l
      left join public.billing_document_lines src on src.id = l.source_line_id
      where l.document_id = p_document_id
        and l.source_line_id is not null
        and (src.id is null or src.document_id <> v_doc.source_document_id)
    ) then
      raise exception 'Une ligne de l''avoir ne correspond pas à la facture d''origine.'
        using errcode = 'check_violation';
    end if;
    if exists (
      select 1 from public.billing_document_lines l
      where l.document_id = p_document_id and l.restock_quantity_milli > 0
        and (l.source_line_id is null or l.product_id is null)
    ) then
      raise exception 'Seule une ligne de produit facturée peut être retournée en stock.'
        using errcode = 'check_violation';
    end if;
    -- Coût d'achat repris de la vente d'origine (retour en stock au même coût).
    update public.billing_document_lines l
    set unit_cost_cents = src.unit_cost_cents
    from public.billing_document_lines src
    where l.document_id = p_document_id and l.source_line_id = src.id;
    if exists (
      select 1
      from public.billing_document_lines l
      join public.billing_document_lines src on src.id = l.source_line_id
      where l.document_id = p_document_id
        and src.document_id = v_doc.source_document_id
        and l.quantity_milli + coalesce((
          select sum(o.quantity_milli)
          from public.billing_document_lines o
          join public.billing_documents od on od.id = o.document_id
          where o.source_line_id = src.id and od.kind = 'credit_note' and od.status = 'issued'
        ), 0) > src.quantity_milli
    ) then
      raise exception 'La quantité créditée dépasse la quantité facturée.' using errcode = 'check_violation';
    end if;
  else
    -- Coût d'achat figé au moment de la vente (produits du catalogue).
    update public.billing_document_lines l
    set unit_cost_cents = p.purchase_price_cents
    from public.billing_products p
    where l.document_id = p_document_id and l.product_id = p.id;
  end if;

  perform private.billing_refresh_totals(p_document_id);

  if v_doc.kind = 'credit_note' then
    -- Avoirs cumulés ≤ facture.
    if (
      select coalesce(sum(c.total_ttc_cents), 0) from public.billing_documents c
      where (c.id = p_document_id or (c.kind = 'credit_note' and c.status = 'issued'))
        and c.source_document_id = v_doc.source_document_id
    ) > (select total_ttc_cents from public.billing_documents where id = v_doc.source_document_id) then
      raise exception 'Le total des avoirs dépasse le montant de la facture.'
        using errcode = 'check_violation';
    end if;
  end if;

  v_year := extract(year from v_doc.issue_date)::integer;
  insert into public.billing_counters (kind, year, last_number)
  values (v_doc.kind, v_year, 1)
  on conflict (kind, year) do update set last_number = public.billing_counters.last_number + 1
  returning last_number into v_seq;

  v_number := case v_doc.kind when 'invoice' then 'F' when 'quote' then 'D' else 'A' end
    || '-' || v_year || '-' || lpad(v_seq::text, 4, '0');

  update public.billing_documents d set
    status = 'issued',
    number = v_number,
    issued_at = now(),
    due_date = case
      when d.kind = 'invoice' then coalesce(d.due_date, d.issue_date + v_settings.payment_terms_days)
      when d.kind = 'quote' then coalesce(d.due_date, d.issue_date + v_settings.quote_validity_days)
      else d.due_date end,
    payment_terms_text = case
      when d.payment_terms_text = '' then v_settings.payment_terms_text else d.payment_terms_text end,
    customer_snapshot = (
      select to_jsonb(c) - 'notes' - 'archived' - 'created_at' - 'updated_at'
      from public.billing_customers c where c.id = d.customer_id
    ),
    company_snapshot = to_jsonb(v_settings) - 'updated_at' - 'id'
  where d.id = p_document_id;

  if v_doc.kind = 'invoice' then
    insert into public.billing_stock_movements (product_id, kind, quantity_milli, moved_on, document_line_id)
    select l.product_id, 'sale', -l.quantity_milli, v_doc.issue_date, l.id
    from public.billing_document_lines l
    join public.billing_products p on p.id = l.product_id and p.stock_tracked
    where l.document_id = p_document_id
    on conflict (document_line_id, kind) do nothing;

    if v_doc.source_document_id is not null then
      update public.billing_documents set status = 'converted'
      where id = v_doc.source_document_id and kind = 'quote'
        and status in ('issued', 'accepted');
    end if;
  elsif v_doc.kind = 'credit_note' then
    insert into public.billing_stock_movements (product_id, kind, quantity_milli, moved_on, document_line_id)
    select l.product_id, 'return', l.restock_quantity_milli, v_doc.issue_date, l.id
    from public.billing_document_lines l
    join public.billing_products p on p.id = l.product_id and p.stock_tracked
    where l.document_id = p_document_id and l.restock_quantity_milli > 0
    on conflict (document_line_id, kind) do nothing;
  end if;

  return query select v_number, false;
end;
$$;

-- ---------------------------------------------------------------------------
-- Compléter un coût d'achat resté inconnu sur une vente émise
-- ---------------------------------------------------------------------------

create function public.billing_complete_line_cost(p_line_id uuid, p_unit_cost_cents bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_document_id uuid;
begin
  if not private.is_admin() then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
  if p_unit_cost_cents is null or p_unit_cost_cents < 0 then
    raise exception 'Coût invalide.' using errcode = 'check_violation';
  end if;

  update public.billing_document_lines
  set unit_cost_cents = p_unit_cost_cents
  where id = p_line_id and unit_cost_cents is null
  returning document_id into v_document_id;
  if v_document_id is null then
    raise exception 'Ce coût est déjà renseigné.' using errcode = 'check_violation';
  end if;

  -- Avoirs liés à cette ligne : le retour en stock reprend le même coût.
  update public.billing_document_lines
  set unit_cost_cents = p_unit_cost_cents
  where source_line_id = p_line_id and unit_cost_cents is null;

  perform private.billing_refresh_totals(v_document_id);
  perform private.billing_refresh_totals(l.document_id)
  from public.billing_document_lines l
  where l.source_line_id = p_line_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits : administrateurs uniquement, aucun accès anonyme
-- ---------------------------------------------------------------------------

revoke all on public.billing_settings, public.billing_customers, public.billing_products,
  public.billing_documents, public.billing_document_lines, public.billing_payments,
  public.billing_expenses, public.billing_stock_movements, public.billing_counters,
  public.billing_product_stock, public.billing_invoice_balances
  from anon, public;

grant select, insert, update, delete on public.billing_customers, public.billing_products,
  public.billing_documents, public.billing_document_lines, public.billing_payments,
  public.billing_expenses, public.billing_stock_movements, public.billing_counters
  to authenticated;
grant select, update on public.billing_settings to authenticated;
grant select on public.billing_product_stock, public.billing_invoice_balances to authenticated;
grant all on public.billing_settings, public.billing_customers, public.billing_products,
  public.billing_documents, public.billing_document_lines, public.billing_payments,
  public.billing_expenses, public.billing_stock_movements, public.billing_counters
  to service_role;

revoke all on function public.billing_save_draft(jsonb, jsonb) from public, anon;
revoke all on function public.billing_issue_document(uuid) from public, anon;
revoke all on function public.billing_complete_line_cost(uuid, bigint) from public, anon;
grant execute on function public.billing_save_draft(jsonb, jsonb) to authenticated;
grant execute on function public.billing_issue_document(uuid) to authenticated;
grant execute on function public.billing_complete_line_cost(uuid, bigint) to authenticated;
revoke all on function private.billing_refresh_totals(uuid) from public, anon;
grant execute on function private.billing_refresh_totals(uuid) to authenticated;

alter table public.billing_settings enable row level security;
alter table public.billing_customers enable row level security;
alter table public.billing_products enable row level security;
alter table public.billing_documents enable row level security;
alter table public.billing_document_lines enable row level security;
alter table public.billing_payments enable row level security;
alter table public.billing_expenses enable row level security;
alter table public.billing_stock_movements enable row level security;
alter table public.billing_counters enable row level security;

create policy "billing_settings: admin" on public.billing_settings
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_customers: admin" on public.billing_customers
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_products: admin" on public.billing_products
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_documents: admin" on public.billing_documents
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_document_lines: admin" on public.billing_document_lines
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_payments: admin" on public.billing_payments
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_expenses: admin" on public.billing_expenses
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_stock_movements: admin" on public.billing_stock_movements
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "billing_counters: admin" on public.billing_counters
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Justificatifs de dépenses : bucket privé, accès administrateurs
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'billing-receipts',
  'billing-receipts',
  false,
  10485760, -- 10 Mo
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do nothing;

create policy "billing-receipts: lecture admin"
  on storage.objects for select to authenticated
  using (bucket_id = 'billing-receipts' and (select private.is_admin()));
create policy "billing-receipts: envoi admin"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'billing-receipts' and (select private.is_admin()));
create policy "billing-receipts: suppression admin"
  on storage.objects for delete to authenticated
  using (bucket_id = 'billing-receipts' and (select private.is_admin()));
