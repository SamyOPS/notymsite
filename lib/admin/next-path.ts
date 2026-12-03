/**
 * Page où revenir après la connexion (paramètre ?suite=). Seules les pages
 * de l'admin et de la facturation sont acceptées, pour ne pas servir de
 * redirection ouverte.
 */
export function safeNextPath(value: unknown): string {
  if (
    typeof value === "string" &&
    /^\/(?:admin|facturation)(?:[/?#]|$)/.test(value) &&
    !/[\\\s]|\/\//.test(value) &&
    !value.startsWith("/admin/connexion")
  ) {
    return value;
  }
  return "/admin";
}
