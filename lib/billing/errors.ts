import { dbErrorMessage } from "@/lib/admin/forms";

type DbError = { code?: string; message?: string; details?: string };

/**
 * Message affiché pour une erreur de la base. Les règles métier
 * (document émis, chronologie, quantités…) lèvent des messages rédigés en
 * français dans la migration : ils sont affichés tels quels.
 */
export function billingErrorMessage(error: DbError): string {
  if (error.code === "P0002") return "Document introuvable.";
  if (error.code === "23514" && error.message && !/violates|viole/.test(error.message)) {
    return error.message;
  }
  if (error.code === "22P02" || error.code === "22003") {
    return "Une valeur saisie est invalide.";
  }
  return dbErrorMessage(error);
}
