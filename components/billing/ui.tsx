import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { monthLabel, shiftMonth } from "@/lib/billing/dates";
import { formatEuros } from "@/lib/billing/money";
import {
  documentKindLabel,
  paymentStatusLabel,
  quoteStatusLabel,
  type InvoicePaymentState,
} from "@/lib/billing/status";

/** Montant en euros, chiffres alignés. */
export function Money({ cents, className }: { cents: number; className?: string }) {
  return <span className={cn("tabular-nums whitespace-nowrap", className)}>{formatEuros(cents)}</span>;
}

/** Sélecteur de mois : ‹ janvier 2026 › (liens, fonctionne sans JavaScript). */
export function MonthSwitcher({
  month,
  pathname,
  params = {},
}: {
  month: string;
  pathname: string;
  params?: Record<string, string>;
}) {
  const href = (m: string) => {
    const search = new URLSearchParams({ ...params, mois: m });
    return `${pathname}?${search.toString()}`;
  };
  const link =
    "inline-flex size-12 items-center justify-center rounded-pill ring-1 ring-line hover:bg-teal-soft";
  return (
    <nav aria-label="Choisir le mois" className="flex items-center gap-2">
      <Link href={href(shiftMonth(month, -1))} className={link} aria-label="Mois précédent">
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <p className="min-w-40 text-center text-body-lg font-semibold first-letter:uppercase">
        {monthLabel(month)}
      </p>
      <Link href={href(shiftMonth(month, 1))} className={link} aria-label="Mois suivant">
        <ChevronRight aria-hidden className="size-5" />
      </Link>
    </nav>
  );
}

/** Recherche (formulaire GET : l'URL garde la recherche). */
export function SearchBox({
  action,
  defaultValue,
  placeholder,
  hidden = {},
}: {
  action: string;
  defaultValue: string;
  placeholder: string;
  hidden?: Record<string, string>;
}) {
  return (
    <form action={action} role="search" className="flex gap-2">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className="sr-only" htmlFor="recherche">
        Rechercher
      </label>
      <input
        id="recherche"
        type="search"
        name="q"
        defaultValue={defaultValue}
        placeholder={placeholder}
        enterKeyHint="search"
        className="h-12 min-w-0 flex-1 rounded-pill border border-line-strong bg-surface-raised px-5 text-body placeholder:text-ink-muted focus-visible:border-teal-deep"
      />
      <button
        type="submit"
        className="inline-flex size-12 shrink-0 items-center justify-center rounded-pill bg-ink text-surface"
        aria-label="Rechercher"
      >
        <Search aria-hidden className="size-5" />
      </button>
    </form>
  );
}

const badge = "inline-flex px-2 py-0.5 text-caption font-semibold whitespace-nowrap";

export function PaymentBadge({ state }: { state: InvoicePaymentState | null }) {
  if (!state) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span
        className={cn(
          badge,
          state.status === "paid" && "bg-teal-soft text-success",
          state.status === "partial" && "bg-wheat-soft text-wheat-ink",
          state.status === "unpaid" && "bg-surface-raised text-ink ring-1 ring-line ring-inset",
          state.status === "credited" && "bg-surface-raised text-ink-muted ring-1 ring-line ring-inset",
          state.status === "overpaid" && "bg-wheat text-on-accent",
        )}
      >
        {paymentStatusLabel[state.status]}
      </span>
      {state.overdue && (
        <span className={cn(badge, "bg-surface-raised text-danger ring-1 ring-danger ring-inset")}>
          En retard
        </span>
      )}
    </span>
  );
}

export function DocumentStatusBadge({ kind, status }: { kind: string; status: string }) {
  if (status === "draft") {
    return <span className={cn(badge, "bg-wheat-soft text-wheat-ink")}>Brouillon</span>;
  }
  if (kind === "quote") {
    return (
      <span
        className={cn(
          badge,
          status === "accepted" || status === "converted"
            ? "bg-teal-soft text-success"
            : status === "declined"
              ? "bg-surface-raised text-danger ring-1 ring-danger ring-inset"
              : "bg-surface-raised text-ink ring-1 ring-line ring-inset",
        )}
      >
        {quoteStatusLabel[status as keyof typeof quoteStatusLabel] ?? status}
      </span>
    );
  }
  return null;
}

export function kindLabel(kind: string): string {
  return documentKindLabel[kind as keyof typeof documentKindLabel] ?? kind;
}

/** Liste en cartes (pas de tableau : aucun défilement horizontal sur mobile). */
export function CardList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("flex flex-col divide-y divide-line border-y border-line", className)}>{children}</ul>;
}

/** Ligne cliquable d'une liste : titre et détail à gauche, montant à droite. */
export function CardLink({
  href,
  title,
  meta,
  aside,
  badges,
}: {
  href: string;
  title: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  badges?: ReactNode;
}) {
  return (
    <li className="relative flex items-start gap-4 py-4 hover:bg-teal-soft/40">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link
          href={href}
          className="truncate text-body font-semibold after:absolute after:inset-0 focus-visible:outline-none"
        >
          {title}
        </Link>
        {meta && <div className="text-caption text-ink-muted">{meta}</div>}
        {badges && <div className="mt-1">{badges}</div>}
      </div>
      {aside && <div className="shrink-0 text-right text-body font-semibold">{aside}</div>}
    </li>
  );
}

/** Indicateur de l'accueil ou du relevé. */
export function Kpi({
  label,
  value,
  href,
  detail,
  warning,
  emphasis = false,
}: {
  label: string;
  value: number;
  href?: string;
  detail?: ReactNode;
  warning?: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div className={cn("relative flex flex-col gap-1 p-5", emphasis ? "bg-ink text-surface" : "bg-surface")}>
      <p className={cn("text-label", emphasis ? "text-surface/80" : "text-ink-muted")}>{label}</p>
      <p className="font-display text-h2 tabular-nums">{formatEuros(value)}</p>
      {detail && <div className={cn("text-caption", emphasis ? "text-surface/80" : "text-ink-muted")}>{detail}</div>}
      {warning && (
        <p className={cn("text-caption font-semibold", emphasis ? "text-wheat" : "text-danger")}>{warning}</p>
      )}
      {href && (
        <Link
          href={href}
          className={cn(
            "mt-1 text-label underline underline-offset-4 after:absolute after:inset-0",
            emphasis ? "text-surface" : "text-ink",
          )}
        >
          Voir le détail
        </Link>
      )}
    </div>
  );
}

/** Bloc de section d'une page. */
export function Section({
  title,
  actions,
  children,
  className,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-h3">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Confirmation affichée après une action (?ok=…). */
export const billingMessages: Record<string, string> = {
  cree: "Enregistré.",
  enregistre: "Modifications enregistrées.",
  supprime: "Supprimé.",
  archive: "Archivé : les documents existants restent consultables.",
  emis: "Document émis : il ne peut plus être modifié.",
  paiement: "Paiement enregistré.",
  remboursement: "Remboursement enregistré.",
  avoir: "Avoir émis.",
  annulee: "Facture annulée : cet avoir remet son solde à zéro.",
  corriger: "Facture d'origine annulée par avoir. Corrigez ce brouillon, puis émettez-le.",
  stock: "Mouvement de stock enregistré.",
  cout: "Coût d'achat complété.",
  statut: "Statut du devis mis à jour.",
};

export function billingMessage(value: string | string[] | undefined): string | null {
  return typeof value === "string" ? (billingMessages[value] ?? null) : null;
}
