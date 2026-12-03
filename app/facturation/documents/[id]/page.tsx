import { Ban, PencilLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import {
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
import { documentCustomerName, getDocument } from "@/lib/billing/data";
import { formatDate } from "@/lib/billing/dates";
import { formatEuros, formatPercent, formatQuantity, marginRateBp } from "@/lib/billing/money";
import { pdfFileName } from "@/lib/billing/pdf";
import { paymentMethodLabel } from "@/lib/billing/status";
import { ActionButton, CompleteCostForm, DraftCreditActions, DuplicateButton, QuoteActions } from "./document-actions";
import { deletePayment } from "../../paiements/actions";
import { SharePdfButton } from "./share-button";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params, searchParams }: PageProps<"/facturation/documents/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const query = await searchParams;
  const detail = await getDocument(id);
  if (!detail) notFound();
  const { document: doc, lines, related, payments, balance, state, source } = detail;
  if (doc.status === "draft" && doc.kind !== "credit_note") {
    redirect(`/facturation/documents/${id}/modifier`);
  }

  const customerName = documentCustomerName(doc);
  const title = `${kindLabel(doc.kind)} ${doc.number ?? "en brouillon"}`;
  const isInvoice = doc.kind === "invoice";
  const issued = doc.status !== "draft";
  const credits = related.filter((r) => r.kind === "credit_note");
  const invoiceFromQuote = related.find((r) => r.kind === "invoice");
  // Facture entièrement annulée par avoir(s) : plus rien à corriger ni annuler.
  const fullyCredited = balance !== null && balance.credited_cents >= doc.total_ttc_cents;
  // Marge privée : avoir = seul le coût des marchandises revenues en stock compte.
  const sales = doc.total_ht_cents;
  const cost = doc.kind === "credit_note" ? doc.total_restock_cost_cents : doc.total_cost_cents;
  const margin = sales - cost;
  const rate = marginRateBp(margin, sales);
  const unknownCostLines = lines.filter(
    (l) => l.unit_cost_cents === null && (doc.kind !== "credit_note" || l.restock_quantity_milli > 0),
  );

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <AdminPageHeader
        title={title}
        back={{
          href: `/facturation/documents?onglet=${isInvoice ? "factures" : doc.kind === "quote" ? "devis" : "avoirs"}`,
          label: "Documents",
        }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <DocumentStatusBadge kind={doc.kind} status={doc.status} />
            <PaymentBadge state={state} />
          </span>
        }
      />
      <SavedNotice message={billingMessage(query.ok)} />

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border border-line p-4 text-body">
        <div className="col-span-2">
          <dt className="text-caption text-ink-muted">Client</dt>
          <dd className="font-semibold">
            {doc.customer_id ? (
              <Link href={`/facturation/clients/${doc.customer_id}`} className="underline underline-offset-4">
                {customerName}
              </Link>
            ) : (
              customerName
            )}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-ink-muted">Date</dt>
          <dd>{formatDate(doc.issue_date)}</dd>
        </div>
        {doc.due_date && (
          <div>
            <dt className="text-caption text-ink-muted">{doc.kind === "quote" ? "Valable jusqu'au" : "Échéance"}</dt>
            <dd>{formatDate(doc.due_date)}</dd>
          </div>
        )}
        <div>
          <dt className="text-caption text-ink-muted">Total TTC</dt>
          <dd className="text-body-lg font-bold">
            <Money cents={doc.total_ttc_cents} />
          </dd>
        </div>
        {balance && (
          <div>
            <dt className="text-caption text-ink-muted">{balance.balance_cents < 0 ? "À rembourser" : "Reste à payer"}</dt>
            <dd className="text-body-lg font-bold">
              <Money cents={Math.abs(balance.balance_cents)} />
            </dd>
          </div>
        )}
        {source?.number && (
          <div className="col-span-2">
            <dt className="text-caption text-ink-muted">
              {source.kind === "quote" ? "Devis d'origine" : "Facture d'origine"}
            </dt>
            <dd>
              <Link href={`/facturation/documents/${source.id}`} className="underline underline-offset-4">
                {source.number} du {formatDate(source.issue_date)}
              </Link>
            </dd>
          </div>
        )}
      </dl>

      {issued ? (
        <SharePdfButton
          href={`/facturation/documents/${doc.id}/pdf`}
          fileName={pdfFileName(doc.kind as "invoice", doc.number)}
          title={title}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="bg-wheat-soft p-4 text-body text-wheat-ink">
            Cet avoir n&apos;est pas encore émis : il n&apos;a ni numéro ni effet sur le solde de la facture.
          </p>
          <DraftCreditActions id={doc.id} />
        </div>
      )}

      {isInvoice && issued && (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {balance && balance.balance_cents > 0 && (
            <ButtonLink href={`/facturation/paiements/nouveau?facture=${doc.id}`} size="lg">
              Enregistrer un paiement
            </ButtonLink>
          )}
          {balance && balance.balance_cents < 0 && (
            <ButtonLink href={`/facturation/paiements/nouveau?facture=${doc.id}&type=remboursement`} size="lg">
              Enregistrer un remboursement
            </ButtonLink>
          )}
          {fullyCredited ? (
            <DuplicateButton id={doc.id} />
          ) : (
            <>
              <ButtonLink href={`/facturation/documents/${doc.id}/annuler?corriger=1`} variant="secondary" size="lg">
                <PencilLine aria-hidden />
                Corriger la facture
              </ButtonLink>
              <ButtonLink href={`/facturation/documents/${doc.id}/annuler`} variant="secondary" size="lg" className="text-danger">
                <Ban aria-hidden />
                Annuler la facture
              </ButtonLink>
              <ButtonLink href={`/facturation/documents/${doc.id}/avoir`} variant="secondary" size="lg">
                Avoir partiel (retour, geste)
              </ButtonLink>
              <DuplicateButton id={doc.id} />
            </>
          )}
        </div>
      )}
      {isInvoice && issued && !fullyCredited && (
        <p className="-mt-4 text-caption text-ink-muted">
          Une facture émise ne se modifie pas et ne se supprime pas (numérotation continue obligatoire) : « Corriger »
          l&apos;annule par un avoir et prépare une nouvelle facture avec les mêmes lignes.
        </p>
      )}
      {doc.kind === "quote" && issued && doc.status !== "converted" && <QuoteActions id={doc.id} status={doc.status} />}
      {doc.kind === "quote" && invoiceFromQuote && (
        <p className="text-body">
          Facture :{" "}
          <Link href={`/facturation/documents/${invoiceFromQuote.id}`} className="font-semibold underline underline-offset-4">
            {invoiceFromQuote.number ?? "brouillon en cours"}
          </Link>
        </p>
      )}
      {doc.kind === "quote" && issued && <DuplicateButton id={doc.id} />}

      <Section title="Lignes">
        <CardList>
          {lines.map((line) => (
            <li key={line.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{line.designation}</p>
                <p className="text-caption text-ink-muted">
                  {formatQuantity(line.quantity_milli)} × {formatEuros(line.unit_price_cents)} HT
                  {line.discount_bp > 0 && ` − ${formatPercent(line.discount_bp)}`} · TVA {formatPercent(line.vat_rate_bp)}
                  {line.restock_quantity_milli > 0 && ` · ${formatQuantity(line.restock_quantity_milli)} revenu(s) en stock`}
                </p>
              </div>
              <Money cents={line.line_net_cents} className="font-semibold" />
            </li>
          ))}
        </CardList>
        <dl className="flex flex-col gap-1 self-end text-body sm:w-80">
          <div className="flex justify-between gap-4">
            <dt>Total HT</dt>
            <dd><Money cents={doc.total_ht_cents} /></dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>TVA</dt>
            <dd><Money cents={doc.total_vat_cents} /></dd>
          </div>
          <div className="flex justify-between gap-4 text-body-lg font-bold">
            <dt>Total TTC</dt>
            <dd><Money cents={doc.total_ttc_cents} /></dd>
          </div>
        </dl>
      </Section>

      {isInvoice && issued && (
        <Section title="Paiements">
          {payments.length === 0 ? (
            <p className="text-body text-ink-muted">Aucun paiement enregistré.</p>
          ) : (
            <CardList>
              {payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-semibold">
                      {p.kind === "refund" ? "Remboursement" : "Paiement"} du {formatDate(p.paid_on)}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {paymentMethodLabel[p.method as keyof typeof paymentMethodLabel] ?? p.method}
                      {p.note && ` · ${p.note}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Money cents={p.kind === "refund" ? -p.amount_cents : p.amount_cents} className="font-semibold" />
                    <ActionButton
                      action={deletePayment.bind(null, p.id, doc.id)}
                      pendingLabel="…"
                      confirmMessage="Supprimer ce paiement (saisie erronée) ?"
                      danger
                    >
                      Supprimer
                    </ActionButton>
                  </div>
                </li>
              ))}
            </CardList>
          )}
          {balance && balance.credited_cents > 0 && (
            <p className="text-body text-ink-muted">Avoirs déduits : {formatEuros(balance.credited_cents)}.</p>
          )}
        </Section>
      )}

      {credits.length > 0 && (
        <Section title="Avoirs">
          <CardList>
            {credits.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                <Link href={`/facturation/documents/${c.id}`} className="font-semibold underline underline-offset-4">
                  {c.number ?? "Avoir en brouillon"}
                </Link>
                <span className="text-caption text-ink-muted">{formatDate(c.issue_date)}</span>
                <Money cents={c.total_ttc_cents} />
              </li>
            ))}
          </CardList>
        </Section>
      )}

      {doc.kind !== "quote" && issued && (
        <details className="border border-line bg-wheat-soft/40 p-4">
          <summary className="min-h-8 cursor-pointer text-label">Ma marge (privé)</summary>
          <div className="mt-4 flex flex-col gap-3 text-body">
            <p className="text-caption text-ink-muted">
              Coûts figés à l&apos;émission. Ces chiffres n&apos;apparaissent jamais sur le PDF du client.
            </p>
            <dl className="flex flex-col gap-1">
              <div className="flex justify-between gap-4">
                <dt>{doc.kind === "credit_note" ? "Ventes HT annulées" : "Ventes HT"}</dt>
                <dd><Money cents={sales} /></dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>{doc.kind === "credit_note" ? "Coût des marchandises revenues en stock" : "Coût des produits vendus"}</dt>
                <dd><Money cents={cost} /></dd>
              </div>
              <div className="flex justify-between gap-4 font-bold">
                <dt>{doc.kind === "credit_note" ? "Marge brute annulée" : "Marge brute"}</dt>
                <dd>
                  <Money cents={margin} />
                  {rate !== null && ` (${formatPercent(rate)})`}
                </dd>
              </div>
            </dl>
            {!doc.cost_complete && (
              <div className="flex flex-col gap-4 border-t border-line pt-3">
                <p className="font-semibold text-danger">Marge incomplète : coût d&apos;achat inconnu.</p>
                {unknownCostLines.map((l) => (
                  <CompleteCostForm key={l.id} documentId={doc.id} lineId={l.id} label={l.designation} />
                ))}
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
