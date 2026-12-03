import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import {
  CardLink,
  CardList,
  DocumentStatusBadge,
  Money,
  PaymentBadge,
  SearchBox,
  billingMessage,
  kindLabel,
} from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { requireAdmin } from "@/lib/admin/auth";
import { cn } from "@/lib/cn";
import { countDrafts, listDocuments, type DocumentTab, type InvoiceFilter } from "@/lib/billing/data";
import { formatDate, isMonth, monthLabel } from "@/lib/billing/dates";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Documents" };

const tabs: { value: DocumentTab; label: string }[] = [
  { value: "factures", label: "Factures" },
  { value: "devis", label: "Devis" },
  { value: "avoirs", label: "Avoirs" },
  { value: "brouillons", label: "Brouillons" },
];

const filters: { value: InvoiceFilter; label: string }[] = [
  { value: "toutes", label: "Toutes" },
  { value: "a-encaisser", label: "À encaisser" },
  { value: "en-retard", label: "En retard" },
  { value: "payees", label: "Payées" },
];

const pill = (active: boolean) =>
  cn(
    "inline-flex min-h-11 items-center rounded-pill px-4 text-label whitespace-nowrap",
    active ? "bg-ink text-on-inverse" : "ring-1 ring-line hover:bg-teal-soft",
  );

export default async function DocumentsPage({ searchParams }: PageProps<"/facturation/documents">) {
  await requireAdmin();
  const params = await searchParams;
  const tab = tabs.find((t) => t.value === params.onglet)?.value ?? "factures";
  const filter = filters.find((f) => f.value === params.filtre)?.value ?? "toutes";
  const month = isMonth(params.mois) ? params.mois : null;
  const q = typeof params.q === "string" ? params.q : "";
  const page = Math.max(1, Number(params.page) || 1);
  const [{ items, total, totalPages }, drafts] = await Promise.all([
    listDocuments({ tab, q, month, filter, page }),
    countDrafts(),
  ]);

  const href = (changes: Record<string, string | null>) => {
    const search = new URLSearchParams();
    const merged = { onglet: tab, filtre: filter === "toutes" ? null : filter, mois: month, q: q || null, ...changes };
    for (const [key, value] of Object.entries(merged)) if (value) search.set(key, value);
    return `/facturation/documents?${search.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Documents"
        actions={
          <>
            <ButtonLink href="/facturation/documents/nouveau">Nouvelle facture</ButtonLink>
            <ButtonLink href="/facturation/documents/nouveau?type=devis" variant="secondary">
              Nouveau devis
            </ButtonLink>
          </>
        }
      />
      <SavedNotice message={billingMessage(params.ok)} />

      <nav aria-label="Type de document" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex gap-2">
          {tabs.map((t) => (
            <li key={t.value}>
              <Link
                href={href({ onglet: t.value, filtre: null, page: null })}
                aria-current={t.value === tab ? "page" : undefined}
                className={pill(t.value === tab)}
              >
                {t.label}
                {t.value === "brouillons" && drafts > 0 && ` (${drafts})`}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {tab === "factures" && (
        <nav aria-label="Filtrer les factures" className="-mx-1 overflow-x-auto px-1">
          <ul className="flex gap-2">
            {filters.map((f) => (
              <li key={f.value}>
                <Link
                  href={href({ filtre: f.value === "toutes" ? null : f.value, page: null })}
                  aria-current={f.value === filter ? "page" : undefined}
                  className={cn(pill(f.value === filter), "min-h-10")}
                >
                  {f.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <SearchBox
        action="/facturation/documents"
        defaultValue={q}
        placeholder="Numéro ou client…"
        hidden={{ onglet: tab, ...(month ? { mois: month } : {}), ...(filter !== "toutes" ? { filtre: filter } : {}) }}
      />

      <p className="text-body text-ink-muted">
        {total} document{total > 1 ? "s" : ""}
        {month && (
          <>
            {" "}
            en {monthLabel(month)} ·{" "}
            <Link href={href({ mois: null, page: null })} className="underline underline-offset-4">
              tous les mois
            </Link>
          </>
        )}
      </p>

      {items.length > 0 ? (
        <CardList>
          {items.map((d) => (
            <CardLink
              key={d.id}
              href={
                d.status === "draft" && d.kind !== "credit_note"
                  ? `/facturation/documents/${d.id}/modifier`
                  : `/facturation/documents/${d.id}`
              }
              title={`${d.number ?? kindLabel(d.kind)} · ${d.customer_name}`}
              meta={
                d.status === "draft"
                  ? `${kindLabel(d.kind)} en brouillon · modifié le ${formatDate(d.updated_at.slice(0, 10))}`
                  : `${formatDate(d.issue_date)}${d.kind === "invoice" && d.due_date ? ` · échéance ${formatDate(d.due_date)}` : ""}`
              }
              badges={
                d.kind === "invoice" && d.status === "issued" ? (
                  <PaymentBadge state={d.state} />
                ) : (
                  <DocumentStatusBadge kind={d.kind} status={d.status} />
                )
              }
              aside={
                <span className="flex flex-col items-end">
                  <Money cents={d.kind === "credit_note" ? -d.total_ttc_cents : d.total_ttc_cents} />
                  {d.balance && d.balance.balance_cents > 0 && d.balance.balance_cents !== d.total_ttc_cents && (
                    <span className="text-caption font-normal text-ink-muted">
                      reste <Money cents={d.balance.balance_cents} />
                    </span>
                  )}
                </span>
              }
            />
          ))}
        </CardList>
      ) : (
        <p className="py-8 text-body text-ink-muted">Aucun document.</p>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        pathname="/facturation/documents"
        searchParams={{ onglet: tab, filtre: filter === "toutes" ? undefined : filter, mois: month ?? undefined, q: q || undefined }}
      />
    </div>
  );
}
