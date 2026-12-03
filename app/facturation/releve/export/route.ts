import { getAdmin } from "@/lib/admin/auth";
import { getMonthlyReport } from "@/lib/billing/data";
import { isMonth } from "@/lib/billing/dates";
import { csvDetails, reportCsv, type CsvDetail } from "@/lib/billing/report-csv";

/** Export CSV du relevé mensuel : ?mois=2026-01&detail=factures */
export async function GET(request: Request) {
  const admin = await getAdmin();
  if (!admin) return new Response("Accès refusé.", { status: 401 });
  const params = new URL(request.url).searchParams;
  const month = params.get("mois");
  if (!isMonth(month)) return new Response("Mois invalide.", { status: 400 });
  const detail = (csvDetails.find((d) => d.value === params.get("detail"))?.value ?? "synthese") as CsvDetail;

  const { report, payments, expenses } = await getMonthlyReport(month);
  const csv = reportCsv(detail, month, report, payments, expenses);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="releve-${month}-${detail}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
