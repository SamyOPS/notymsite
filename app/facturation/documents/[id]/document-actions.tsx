"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  completeLineCost,
  convertQuote,
  deleteDraft,
  duplicateDocument,
  issueSavedDocument,
  setQuoteStatus,
  type ActionResult,
} from "../actions";

function ErrorText({ result }: { result: ActionResult | null | undefined }) {
  if (!result || result.ok) return null;
  return (
    <p role="alert" className="text-body font-semibold text-danger">
      {result.message}
    </p>
  );
}

/** Bouton qui appelle une action serveur (redirection en cas de succès). */
export function ActionButton({
  action,
  children,
  pendingLabel,
  variant = "secondary",
  confirmMessage,
  danger = false,
}: {
  action: () => Promise<ActionResult>;
  children: React.ReactNode;
  pendingLabel: string;
  variant?: "primary" | "secondary";
  confirmMessage?: string;
  danger?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant={variant}
        size="lg"
        disabled={pending}
        className={danger ? "text-danger" : undefined}
        onClick={() => {
          if (confirmMessage && !window.confirm(confirmMessage)) return;
          startTransition(async () => setResult(await action()));
        }}
      >
        {pending ? pendingLabel : children}
      </Button>
      <ErrorText result={result} />
    </div>
  );
}

export function QuoteActions({ id, status }: { id: string; status: string }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {status !== "declined" && (
        <ActionButton action={() => convertQuote(id)} pendingLabel="Préparation…" variant="primary">
          Transformer en facture
        </ActionButton>
      )}
      {status !== "accepted" && (
        <ActionButton action={() => setQuoteStatus(id, "accepted")} pendingLabel="Enregistrement…">
          Marquer accepté
        </ActionButton>
      )}
      {status !== "declined" && (
        <ActionButton action={() => setQuoteStatus(id, "declined")} pendingLabel="Enregistrement…">
          Marquer refusé
        </ActionButton>
      )}
    </div>
  );
}

export function DuplicateButton({ id }: { id: string }) {
  return (
    <ActionButton action={() => duplicateDocument(id)} pendingLabel="Copie…">
      Dupliquer en nouvelle facture
    </ActionButton>
  );
}

/** Avoir resté en brouillon (émission interrompue). */
export function DraftCreditActions({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          size="lg"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await issueSavedDocument(id);
              setResult(r);
              if (r.ok) router.replace(`/facturation/documents/${id}?ok=avoir`);
            })
          }
        >
          {pending ? "Émission…" : "Émettre l'avoir"}
        </Button>
        <ActionButton
          action={() => deleteDraft(id)}
          pendingLabel="Suppression…"
          confirmMessage="Supprimer ce brouillon d'avoir ?"
          danger
        >
          Supprimer le brouillon
        </ActionButton>
      </div>
      <ErrorText result={result} />
    </div>
  );
}

/** Coût d'achat resté inconnu : à compléter (donnée privée). */
export function CompleteCostForm({ documentId, lineId, label }: { documentId: string; lineId: string; label: string }) {
  const [state, formAction, pending] = useActionState(
    completeLineCost.bind(null, documentId, lineId),
    null,
  );
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <label htmlFor={`cout-${lineId}`} className="text-label">
        Coût d&apos;achat HT unitaire de « {label} » (€)
      </label>
      <div className="flex gap-2">
        <input
          id={`cout-${lineId}`}
          name="cost"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          className="h-12 w-32 border border-line-strong bg-surface-raised px-3 text-body"
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Enregistrement…" : "Compléter"}
        </Button>
      </div>
      <ErrorText result={state} />
    </form>
  );
}
