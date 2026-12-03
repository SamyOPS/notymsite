import type { Metadata } from "next";
import { AdminPageHeader, SavedNotice } from "@/components/admin/page-header";
import { CardLink, CardList, SearchBox, billingMessage } from "@/components/billing/ui";
import { ButtonLink } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { listCustomers } from "@/lib/billing/data";

// Dépend de la session : rendue à chaque requête.
export const instant = false;

export const metadata: Metadata = { title: "Clients" };

export default async function CustomersPage({ searchParams }: PageProps<"/facturation/clients">) {
  await requireAdmin();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const customers = await listCustomers(q);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Clients"
        actions={<ButtonLink href="/facturation/clients/nouveau">Nouveau client</ButtonLink>}
      />
      <SavedNotice
        message={params.ok === "archive" ? "Client archivé : ses documents restent consultables." : billingMessage(params.ok)}
      />
      <SearchBox action="/facturation/clients" defaultValue={q} placeholder="Nom, ville, téléphone, e-mail…" />
      {customers.length > 0 ? (
        <CardList>
          {customers.map((c) => (
            <CardLink
              key={c.id}
              href={`/facturation/clients/${c.id}`}
              title={c.name}
              meta={[c.kind === "individual" ? "Particulier" : "Professionnel", c.city, c.phone].filter(Boolean).join(" · ")}
            />
          ))}
        </CardList>
      ) : (
        <p className="py-8 text-body text-ink-muted">{q ? "Aucun client trouvé." : "Aucun client pour l'instant."}</p>
      )}
    </div>
  );
}
