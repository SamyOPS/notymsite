/**
 * Recherche tolérante pour la saisie sur téléphone : sans accents ni
 * majuscules, et chaque mot peut se trouver n'importe où (« pepsi 50 »
 * trouve « PEPSI ZERO FR 12 x 50CL », « cafe » trouve « Café »).
 */

export function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function searchTerms(query: string): string[] {
  return normalizeSearch(query).split(/\s+/).filter(Boolean);
}

/** `text` déjà normalisé (normalizeSearch) ; vrai si tous les mots y figurent. */
export function matchesTerms(text: string, terms: readonly string[]): boolean {
  return terms.length > 0 && terms.every((term) => text.includes(term));
}
