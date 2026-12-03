"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatEuros } from "@/lib/billing/money";
import { cancelInvoice } from "../../actions";

/** Annulation (avoir total) d'une facture émise, suivie ou non d'une facture corrigée. */
export function CancelInvoiceForm({
  invoiceId,
  creditId,
  replacementId,
  number,
  amountTtc,
  hasProducts,
}: {
  invoiceId: string;
  creditId: string;
  replacementId: string | null;
  number: string;
  amountTtc: number;
  hasProducts: boolean;
}) {
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const correct = replacementId !== null;

  const submit = () => {
    setError(null);
    const question = correct
      ? `Annuler la facture ${number} par un avoir de ${formatEuros(amountTtc)} TTC et préparer une facture corrigée ?`
      : `Annuler la facture ${number} par un avoir de ${formatEuros(amountTtc)} TTC ? C'est définitif.`;
    if (!window.confirm(question)) return;
    startTransition(async () => {
      try {
        // En cas de succès, l'action redirige (avoir, ou brouillon à corriger).
        const result = await cancelInvoice({
          invoice_id: invoiceId,
          credit_id: creditId,
          replacement_id: replacementId,
          restock: hasProducts && restock,
          reason,
        });
        if (result && !result.ok) setError(result.message);
      } catch (cause) {
        // La redirection de Next.js passe aussi par une exception : on la laisse filer.
        if (cause instanceof Error && "digest" in cause && String(cause.digest).startsWith("NEXT_REDIRECT")) throw cause;
        setError("La connexion a été interrompue. Réessayez : rien ne sera fait deux fois.");
      }
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {hasProducts && (
        <div className="flex flex-col gap-1">
          <Checkbox checked={restock} onChange={(e) => setRestock(e.target.checked)}>
            Remettre les produits en stock
          </Checkbox>
          <p className="text-caption text-ink-muted">
            {correct
              ? "Laissez coché : la facture corrigée les déduira de nouveau à son émission."
              : "Décochez si la marchandise est restée chez le client (le stock ne bouge pas)."}
          </p>
        </div>
      )}
      <label className="flex flex-col gap-2 text-label">
        Motif (imprimé sur l&apos;avoir, facultatif)
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          placeholder={correct ? "Erreur de quantité, de prix…" : "Commande annulée, facture en double…"}
          autoComplete="off"
          className="h-12 w-full border border-line-strong bg-surface-raised px-3 text-body"
        />
      </label>
      {error && (
        <p role="alert" className="border-2 border-danger bg-surface-raised p-4 text-body font-semibold text-danger">
          {error}
        </p>
      )}
      <Button size="lg" onClick={submit} disabled={pending} className={correct ? undefined : "bg-danger"}>
        {pending
          ? "Annulation…"
          : correct
            ? "Annuler et préparer la facture corrigée"
            : `Annuler la facture ${number}`}
      </Button>
    </div>
  );
}
