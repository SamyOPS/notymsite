import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { billingSections } from "@/components/billing/nav";
import { requireAdmin } from "@/lib/admin/auth";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Plus" };

/** Toutes les rubriques, pour la barre de navigation mobile. */
export default async function MorePage() {
  await requireAdmin();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h2">Rubriques</h1>
      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {billingSections.map((s) => (
          <li key={s.href}>
            <Link href={s.href} className="flex min-h-14 items-center justify-between gap-4 text-body-lg font-semibold">
              {s.label}
              <ChevronRight aria-hidden className="size-5 text-ink-muted" />
            </Link>
          </li>
        ))}
        <li>
          <Link href="/admin" className="flex min-h-14 items-center justify-between gap-4 text-body-lg font-semibold">
            Administration du site
            <ChevronRight aria-hidden className="size-5 text-ink-muted" />
          </Link>
        </li>
      </ul>
    </div>
  );
}
