"use client";

import {
  FileText,
  House,
  Menu,
  Plus,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export const BILLING_HOME = "/facturation";

/** Toutes les rubriques (barre du haut sur ordinateur, page « Plus » sur mobile). */
export const billingSections = [
  { href: "/facturation", label: "Accueil" },
  { href: "/facturation/documents", label: "Documents" },
  { href: "/facturation/clients", label: "Clients" },
  { href: "/facturation/produits", label: "Produits et stock" },
  { href: "/facturation/paiements", label: "Paiements" },
  { href: "/facturation/depenses", label: "Dépenses" },
  { href: "/facturation/releve", label: "Relevé mensuel" },
  { href: "/facturation/reglages", label: "Réglages" },
] as const;

const mobileItems: { href: string; label: string; icon: LucideIcon; match?: string[] }[] = [
  { href: "/facturation", label: "Accueil", icon: House },
  { href: "/facturation/documents", label: "Documents", icon: FileText },
  { href: "/facturation/documents/nouveau", label: "Créer", icon: Plus },
  { href: "/facturation/clients", label: "Clients", icon: Users },
  {
    href: "/facturation/plus",
    label: "Plus",
    icon: Menu,
    match: [
      "/facturation/plus",
      "/facturation/produits",
      "/facturation/paiements",
      "/facturation/depenses",
      "/facturation/releve",
      "/facturation/reglages",
    ],
  },
];

function isActive(pathname: string | null, href: string, match?: string[]) {
  if (!pathname) return false;
  if (match) return match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
  if (href === BILLING_HOME) return pathname === href;
  if (href === "/facturation/documents/nouveau") return pathname === href;
  if (href === "/facturation/documents")
    return pathname.startsWith(href) && pathname !== "/facturation/documents/nouveau";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function BillingNav({ static: isStatic = false }: { static?: boolean }) {
  return isStatic ? <NavContent pathname={null} /> : <ActiveNav />;
}

function ActiveNav() {
  return <NavContent pathname={usePathname()} />;
}

function NavContent({ pathname }: { pathname: string | null }) {
  return (
    <>
      {/* Ordinateur : toutes les rubriques en haut. */}
      <nav aria-label="Facturation" className="hidden lg:block">
        <ul className="container-site flex gap-1">
          {billingSections.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-12 items-center border-b-2 px-3 text-label whitespace-nowrap",
                    active
                      ? "border-ink text-ink"
                      : "border-transparent text-ink-muted hover:text-ink",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Téléphone : barre fixe en bas, à portée de pouce. */}
      <nav
        aria-label="Facturation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {mobileItems.map((item) => {
            const active = isActive(pathname, item.href, item.match);
            const Icon = item.icon;
            const create = item.label === "Créer";
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-16 flex-col items-center justify-center gap-1 text-caption font-semibold",
                    active ? "text-ink" : "text-ink-muted",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex items-center justify-center rounded-pill",
                      create
                        ? "size-10 bg-teal-deep text-on-teal"
                        : cn("h-7 w-12", active && "bg-teal-soft"),
                    )}
                  >
                    <Icon aria-hidden className="size-5" />
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
