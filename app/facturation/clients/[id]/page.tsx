import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeleteForm } from "@/components/admin/form-ui";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import {
  CardLink,
  CardList,
  DocumentStatusBadge,
  Money,
  PaymentBadge,
  Section,
  billingMessage,
  kindLabel,
} from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { getCustomer, getCustomerActivity } from "@/lib/billing/data";
import { formatDate } from "@/lib/billing/dates";
import { paymentMethodLabel } from "@/lib/billing/status";
import { DuplicateButton } from "../../documents/[id]/document-actions";
import { deleteCustomer } from "../actions";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Client" };

export default async function CustomerPage({ params, searchParams }: PageProps<"/facturation/clients/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const query = await searchParams;
  const [customer, activity] = await Promise.all([getCustomer(id), getCustomerActivity(id)]);
  if (!customer) notFound();
  const quotes = activity.documents.filter((d) => d.kind === "quote");
  const invoices = activity.documents.filter((d) => d.kind !== "quote");
  const lastInvoice = activity.documents.find((d) => d.kind === "invoice" && d.status === "issued");
  const contact = [
    customer.contact_name,
    customer.phone,
    customer.email,
    [customer.address_line, `${customer.postal_code} ${customer.city}`.trim()].filter(Boolean).join(", "),
    customer.siren && `SIREN ${customer.siren}`,
    customer.vat_number && `TVA ${customer.vat_number}`,
  ].filter(Boolean);

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <AdminPageHeader
        title={customer.name}
        back={{ href: "/facturation/clients", label: "Clients" }}
        description={customer.kind === "individual" ? "Particulier" : "Professionnel"}
        actions={
          <ButtonLink href={`/facturation/clients/${id}/modifier`} variant="secondary">
            Modifier
          </ButtonLink>
        }
      />
      <SavedNotice message={billingMessage(query.ok)} />

      <div className="grid gap-px border border-line bg-line sm:grid-cols-2">
        <div className="bg-surface p-4">
          <p className="text-caption text-ink-muted">Reste à recevoir</p>
          <p className="font-display text-h2">
            <Money cents={activity.balance} />
          </p>
        </div>
        <div className="flex flex-col gap-1 bg-surface p-4 text-body">
          {contact.length ? contact.map((line) => <p key={line}>{line}</p>) : <p className="text-ink-muted">Aucune coordonnée.</p>}
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <ButtonLink href={`/facturation/documents/nouveau?client=${id}`} size="lg">
          Nouvelle facture
        </ButtonLink>
        <ButtonLink href={`/facturation/documents/nouveau?type=devis&client=${id}`} variant="secondary" size="lg">
          Nouveau devis
        </ButtonLink>
        {lastInvoice && <DuplicateButton id={lastInvoice.id} />}
      </div>
      {lastInvoice && (
        <p className="-mt-4 text-caption text-ink-muted">
          « Dupliquer » reprend les lignes de la dernière facture ({lastInvoice.number}) dans un nouveau brouillon.
        </p>
      )}

      <Section title="Factures et avoirs">
        {invoices.length ? (
          <CardList>
            {invoices.map((d) => (
              <CardLink
                key={d.id}
                href={d.status === "draft" && d.kind === "invoice" ? `/facturation/documents/${d.id}/modifier` : `/facturation/documents/${d.id}`}
                title={d.number ?? `${kindLabel(d.kind)} en brouillon`}
                meta={formatDate(d.issue_date)}
                badges={d.state ? <PaymentBadge state={d.state} /> : <DocumentStatusBadge kind={d.kind} status={d.status} />}
                aside={<Money cents={d.kind === "credit_note" ? -d.total_ttc_cents : d.total_ttc_cents} />}
              />
            ))}
          </CardList>
        ) : (
          <p className="text-body text-ink-muted">Aucune facture.</p>
        )}
      </Section>

      <Section title="Devis">
        {quotes.length ? (
          <CardList>
            {quotes.map((d) => (
              <CardLink
                key={d.id}
                href={d.status === "draft" ? `/facturation/documents/${d.id}/modifier` : `/facturation/documents/${d.id}`}
                title={d.number ?? "Devis en brouillon"}
                meta={formatDate(d.issue_date)}
                badges={<DocumentStatusBadge kind={d.kind} status={d.status} />}
                aside={<Money cents={d.total_ttc_cents} />}
              />
            ))}
          </CardList>
        ) : (
          <p className="text-body text-ink-muted">Aucun devis.</p>
        )}
      </Section>

      <Section title="Paiements">
        {activity.payments.length ? (
          <CardList>
            {activity.payments.map((p) => (
              <CardLink
                key={p.id}
                href={`/facturation/documents/${p.invoice_id}`}
                title={`${formatDate(p.paid_on)} · ${p.invoice_number}`}
                meta={paymentMethodLabel[p.method as keyof typeof paymentMethodLabel] ?? p.method}
                aside={<Money cents={p.kind === "refund" ? -p.amount_cents : p.amount_cents} />}
              />
            ))}
          </CardList>
        ) : (
          <p className="text-body text-ink-muted">Aucun paiement.</p>
        )}
      </Section>

      {customer.notes && (
        <Section title="Notes internes">
          <p className="text-body whitespace-pre-line">{customer.notes}</p>
        </Section>
      )}

      <DeleteForm
        action={deleteCustomer.bind(null, id)}
        confirmMessage="Supprimer ce client ? S'il a des documents, il sera seulement archivé."
        label="Supprimer ou archiver"
      />
    </div>
  );
}
