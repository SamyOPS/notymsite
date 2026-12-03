"use client";

import { ArchiveRestore } from "lucide-react";
import { useActionState } from "react";
import { FormAlert } from "@/components/admin/form-ui";
import { Button } from "@/components/ui/button";
import type { AdminFormState } from "@/lib/admin/forms";
import { idleState } from "@/lib/admin/forms";

/** Remet en vente un produit archivé (action neutre, sans confirmation). */
export function RestoreForm({
  action,
}: {
  action: (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;
}) {
  const [state, formAction, pending] = useActionState(action, idleState);
  return (
    <form action={formAction} className="flex flex-col items-start gap-3">
      <Button type="submit" variant="secondary" disabled={pending}>
        <ArchiveRestore aria-hidden />
        {pending ? "Enregistrement…" : "Remettre en vente"}
      </Button>
      <FormAlert state={state} />
    </form>
  );
}
