import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/admin/auth";
import { getCustomer } from "@/lib/billing/data";
import { CustomerForm } from "../../customer-form";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Modifier le client" };

export default async function EditCustomerPage({ params }: PageProps<"/facturation/clients/[id]/modifier">) {
  await requireAdmin();
  const { id } = await params;
  const customer = await getCustomer(id);
  if (!customer) notFound();
  const fields = {
    kind: customer.kind,
    name: customer.name,
    contact_name: customer.contact_name,
    email: customer.email,
    phone: customer.phone,
    address_line: customer.address_line,
    postal_code: customer.postal_code,
    city: customer.city,
    country: customer.country,
    siren: customer.siren,
    vat_number: customer.vat_number,
    notes: customer.notes,
  };

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Modifier le client"
        back={{ href: `/facturation/clients/${id}`, label: customer.name }}
        description="Les factures déjà émises gardent les coordonnées de leur date d'émission."
      />
      <CustomerForm id={id} initial={fields} />
    </div>
  );
}
