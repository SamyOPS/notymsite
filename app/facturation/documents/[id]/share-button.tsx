"use client";

import { Download, Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Partage du PDF : feuille de partage du téléphone (WhatsApp, e-mail…) si
 * le navigateur sait partager des fichiers, sinon téléchargement.
 */
export function SharePdfButton({ href, fileName, title }: { href: string; fileName: string; title: string }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const download = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const share = async () => {
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(href, { credentials: "same-origin" });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      const file = new File([blob], fileName, { type: "application/pdf" });
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title });
          return;
        } catch (error) {
          // Partage annulé par l'utilisateur : rien d'autre à faire.
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      download(blob);
      setMessage("Partage non disponible sur cet appareil : le PDF a été téléchargé.");
    } catch {
      setMessage("Le PDF n'a pas pu être préparé. Vérifiez la connexion et réessayez.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button size="lg" onClick={share} disabled={pending}>
          <Share2 aria-hidden />
          {pending ? "Préparation…" : "Partager le PDF"}
        </Button>
        <a
          href={`${href}?telecharger=1`}
          download={fileName}
          className="inline-flex min-h-13 items-center justify-center gap-2 rounded-pill border-2 border-current px-7 text-body-lg font-semibold hover:bg-current/10"
        >
          <Download aria-hidden className="size-5" />
          Télécharger
        </a>
      </div>
      {message && (
        <p role="status" className="text-caption text-ink-muted">
          {message}
        </p>
      )}
    </div>
  );
}
