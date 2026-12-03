"use client";

import { Camera, FileUp, Trash2 } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { FormAlert, SubmitButton, formValues } from "@/components/admin/form-ui";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { idleState, type FormValues } from "@/lib/admin/forms";
import { prepareImage } from "@/lib/admin/prepare-image";
import { expenseCategoryLabel } from "@/lib/billing/status";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { RECEIPTS_BUCKET } from "@/lib/supabase/env";
import { saveExpense } from "./actions";

const MAX_PDF = 10 * 1024 * 1024;

export function ExpenseForm({
  expenseId,
  initial,
  receiptUrl,
  franchise,
}: {
  expenseId: string;
  initial: FormValues;
  /** Lien signé (temporaire) vers le justificatif déjà enregistré. */
  receiptUrl: string | null;
  franchise: boolean;
}) {
  const [state, formAction] = useActionState(saveExpense, idleState);
  const v = formValues(state, initial);
  const [receipt, setReceipt] = useState(v.text("receipt_path"));
  const [preview, setPreview] = useState<string | null>(receiptUrl);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const inputId = useId();

  // Photo réduite (comme les photos produits) ou PDF tel quel, dans un
  // dossier propre à la dépense du bucket privé.
  async function upload(file: File) {
    setUploadError(null);
    setUploading(true);
    try {
      let body: Blob = file;
      let extension = "pdf";
      if (file.type === "application/pdf") {
        if (file.size > MAX_PDF) throw new Error("PDF trop lourd (10 Mo maximum).");
      } else {
        const prepared = await prepareImage(file);
        body = prepared.blob;
        extension = prepared.extension;
      }
      const path = `${expenseId}/${crypto.randomUUID()}.${extension}`;
      const supabase = createBrowserSupabase();
      const { error } = await supabase.storage
        .from(RECEIPTS_BUCKET)
        .upload(path, body, { contentType: body.type || "application/pdf", upsert: false });
      if (error) throw new Error("L'envoi a échoué. Vérifiez la connexion ou reconnectez-vous.");
      setReceipt(path);
      setPreview(extension === "pdf" ? null : URL.createObjectURL(body));
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "L'envoi a échoué.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <form action={formAction} className="flex max-w-xl flex-col gap-5" noValidate>
      <FormAlert state={state} />
      <input type="hidden" name="id" value={expenseId} />
      <input type="hidden" name="receipt_path" value={receipt} />
      <div className="grid grid-cols-2 gap-5">
        <Input
          label="Montant payé TTC (€)"
          name="amount_cents"
          inputMode="decimal"
          defaultValue={v.text("amount_cents")}
          error={v.error("amount_cents")}
          required
          autoComplete="off"
          className="text-body-lg font-semibold"
        />
        <Input label="Date" name="spent_on" type="date" defaultValue={v.text("spent_on")} error={v.error("spent_on")} required />
      </div>
      <Select label="Catégorie" name="category" defaultValue={v.text("category") || "autre"} error={v.error("category")}>
        {Object.entries(expenseCategoryLabel).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      <p className="-mt-3 text-caption text-ink-muted">
        Les achats de marchandises revendues ne sont pas des dépenses : ils sont comptés dans le coût des produits
        vendus (prix d&apos;achat des produits). Enregistrez-les en entrée de stock.
      </p>
      <Input label="Libellé (facultatif)" name="label" defaultValue={v.text("label")} error={v.error("label")} autoComplete="off" />
      {franchise ? (
        <input type="hidden" name="vat_cents" value="" />
      ) : (
        <Input
          label="Dont TVA récupérable (€, facultatif)"
          name="vat_cents"
          inputMode="decimal"
          defaultValue={v.text("vat_cents")}
          error={v.error("vat_cents")}
          hint="La dépense comptée dans le relevé est le montant payé moins cette TVA."
          autoComplete="off"
        />
      )}

      <div className="flex flex-col gap-3">
        <p className="text-label">Justificatif (facultatif)</p>
        {receipt ? (
          <div className="flex flex-col gap-3 border border-line p-3">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- aperçu local ou lien signé temporaire
              <img src={preview} alt="Justificatif" className="max-h-64 w-auto self-start object-contain" />
            ) : (
              <p className="text-body">Justificatif enregistré (PDF).</p>
            )}
            <button
              type="button"
              onClick={() => {
                setReceipt("");
                setPreview(null);
              }}
              className="inline-flex min-h-11 items-center gap-2 self-start text-label text-danger"
            >
              <Trash2 aria-hidden className="size-4" />
              Retirer le justificatif
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-pill border-2 border-current px-5 text-label">
              <Camera aria-hidden className="size-5" />
              Prendre en photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                  e.target.value = "";
                }}
              />
            </label>
            <label
              htmlFor={inputId}
              className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-pill border-2 border-current px-5 text-label"
            >
              <FileUp aria-hidden className="size-5" />
              Choisir un fichier
            </label>
            <input
              id={inputId}
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
          </div>
        )}
        {uploading && <p role="status" className="text-caption text-ink-muted">Envoi du justificatif…</p>}
        {(uploadError || v.error("receipt_path")) && (
          <p className="text-caption font-semibold text-danger">{uploadError ?? v.error("receipt_path")}</p>
        )}
      </div>
      <div>
        <SubmitButton>Enregistrer la dépense</SubmitButton>
      </div>
    </form>
  );
}
