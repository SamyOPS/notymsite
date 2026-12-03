import type { Metadata } from "next";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { CustomerForm } from "../customer-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Nouveau client" };

export default async function NewCustomerPage() {
  await requireAdmin();
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title="Nouveau client" back={{ href: "/facturation/clients", label: "Clients" }} />
      <CustomerForm id={null} initial={{ kind: "company", country: "France" }} />
    </div>
  );
}
