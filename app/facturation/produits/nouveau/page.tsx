import type { Metadata } from "next";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { getSettings } from "@/lib/billing/data";
import { percentToInput } from "@/lib/billing/money";
import { ProductForm } from "../product-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Nouveau produit" };

export default async function NewProductPage() {
  await requireAdmin();
  const settings = await getSettings();
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title="Nouveau produit" back={{ href: "/facturation/produits", label: "Produits" }} />
      <ProductForm
        id={null}
        franchise={settings.vat_regime === "franchise"}
        initial={{ vat_rate_bp: percentToInput(settings.default_vat_rate_bp) }}
      />
    </div>
  );
}
