import { LogOut } from "lucide-react";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BillingNav } from "@/components/billing/nav";
import { getAdmin } from "@/lib/admin/auth";
import { signOut } from "../admin/connexion/actions";

export const metadata: Metadata = {
  title: { default: "Facturation", template: "%s · Facturation" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  // Pas de zoom automatique iOS sur les champs (police ≥ 16 px partout).
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/**
 * Application de facturation (privée). Ce layout n'est pas une barrière de
 * sécurité : chaque page, route et action appelle requireAdmin(), et la RLS
 * protège chaque table. Toutes les pages dépendent de la session : chacune
 * déclare `instant = false`.
 */
export default function BillingLayout({ children }: LayoutProps<"/facturation">) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="border-b border-line bg-surface">
        <div className="container-site flex min-h-14 items-center gap-4">
          <Link href="/facturation" className="font-display text-h3">
            Facturation
          </Link>
          <div className="ml-auto flex items-center gap-4">
            <Suspense fallback={null}>
              <Account />
            </Suspense>
          </div>
        </div>
        <Suspense fallback={<BillingNav static />}>
          <BillingNav />
        </Suspense>
      </header>
      {/* Marge basse : la barre de navigation fixe ne masque pas le contenu. */}
      <main className="container-site flex-1 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:py-10">
        {children}
      </main>
    </div>
  );
}

async function Account() {
  const admin = await getAdmin();
  if (!admin) return null;
  return (
    <form action={signOut} className="flex items-center gap-3">
      {admin.email && (
        <span className="hidden text-caption text-ink-muted sm:inline">{admin.email}</span>
      )}
      <button
        type="submit"
        className="inline-flex min-h-11 items-center gap-1.5 text-label underline-offset-4 hover:underline"
      >
        <LogOut aria-hidden className="size-4" />
        <span className="sr-only sm:not-sr-only">Se déconnecter</span>
      </button>
    </form>
  );
}
