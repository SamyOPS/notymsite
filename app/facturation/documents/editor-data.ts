import "server-only";
import { missingCompanyFields } from "@/lib/billing/company";
import { asCompany, getSettings, listCustomers, listProducts } from "@/lib/billing/data";
import type { CustomerOption } from "../clients/actions";
import type { ProductOption } from "../produits/actions";

/** Données communes de l'éditeur : clients, produits (avec coûts : page privée), réglages. */
export async function loadEditorData(includeProductIds: string[] = []) {
  const [settings, customers, products] = await Promise.all([
    getSettings(),
    listCustomers(),
    listProducts("", { includeArchived: includeProductIds.length > 0 }),
  ]);
  const wanted = new Set(includeProductIds);
  return {
    settings,
    missingCompany: missingCompanyFields(asCompany(settings)),
    customers: customers.map(
      (c): CustomerOption => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        city: c.city,
        email: c.email,
        phone: c.phone,
      }),
    ),
    products: products
      .filter((p) => !p.archived || wanted.has(p.id))
      .map(
        (p): ProductOption => ({
          id: p.id,
          name: p.name,
          reference: p.reference,
          unit: p.unit,
          sale_price_cents: p.sale_price_cents,
          vat_rate_bp: p.vat_rate_bp,
          purchase_price_cents: p.purchase_price_cents,
          stock_tracked: p.stock_tracked,
          stock_milli: p.stock_milli,
        }),
      ),
  };
}
