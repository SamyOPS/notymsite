import type { MetadataRoute } from "next";
import { site } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/styleguide",
        "/admin",
        "/facturation",
        // Filtres, tris, recherche et pagination du catalogue : chaque
        // combinaison est une page calculée à la demande (CPU Vercel). Les
        // produits restent découverts par le plan du site.
        "/catalogue?",
        "/catalogue/*?",
      ],
    },
    sitemap: `${site.url}/sitemap.xml`,
  };
}
