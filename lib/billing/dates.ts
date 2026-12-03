/**
 * Dates de la facturation : jours civils au format ISO « AAAA-MM-JJ »,
 * toujours sur le fuseau de Paris (une facture émise à 0 h 30 est datée du
 * jour français, pas de la veille en UTC). Mois au format « AAAA-MM ».
 */

const TIME_ZONE = "Europe/Paris";

const isoDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Jour courant à Paris, « 2026-01-15 ». */
export function todayParis(now: Date = new Date()): string {
  return isoDay.format(now);
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

/** Jour valide au format ISO (le 31/02 est refusé). */
export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DAY_RE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d &&
    y >= 2000 &&
    y <= 2100
  );
}

export function isMonth(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = MONTH_RE.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  const year = Number(match[1]);
  return month >= 1 && month <= 12 && year >= 2000 && year <= 2100;
}

/** « 2026-01-15 » → « 15/01/2026 » */
export function formatDate(day: string | null | undefined): string {
  if (!day) return "";
  const match = DAY_RE.exec(day.slice(0, 10));
  if (!match) return day;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** Mois d'un jour : « 2026-01-15 » → « 2026-01 ». */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** Mois demandé dans l'URL (?mois=2026-01), sinon le mois courant. */
export function resolveMonth(value: unknown, today: string = todayParis()): string {
  return isMonth(value) ? value : monthOf(today);
}

/** Bornes d'un mois : premier jour inclus, premier jour du mois suivant exclu. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${shiftMonth(month, 1)}-01` };
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + delta;
  const year = Math.floor(index / 12);
  const mon = (index % 12) + 1;
  return `${year}-${String(mon).padStart(2, "0")}`;
}

const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

/** « 2026-01 » → « janvier 2026 » */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return `${MONTHS[m - 1]} ${y}`;
}
