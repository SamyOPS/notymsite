import { getAdmin } from "@/lib/admin/auth";
import { getDocument, getSettings } from "@/lib/billing/data";
import { renderDocumentPdf, pdfFileName } from "@/lib/billing/pdf";
import { toPdfInput } from "@/lib/billing/pdf-input";

/**
 * PDF d'un document, réservé à l'administrateur connecté. Un document émis
 * est rendu à partir de ses copies figées : il est identique à chaque
 * téléchargement. ?telecharger=1 force l'enregistrement du fichier.
 */
export async function GET(request: Request, { params }: RouteContext<"/facturation/documents/[id]/pdf">) {
  const admin = await getAdmin();
  if (!admin) return new Response("Accès refusé.", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Introuvable.", { status: 404 });

  const detail = await getDocument(id);
  if (!detail) return new Response("Introuvable.", { status: 404 });
  const { document: doc, lines, customer, source } = detail;
  const settings = doc.status === "draft" ? await getSettings() : null;

  const bytes = await renderDocumentPdf(
    toPdfInput(doc, lines, { company: settings, customer }, source),
  );
  const fileName = pdfFileName(doc.kind as "invoice", doc.status === "draft" ? null : doc.number);
  const download = new URL(request.url).searchParams.has("telecharger");
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
