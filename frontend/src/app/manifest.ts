import type { MetadataRoute } from "next";

/** Web app manifest; the icons come from brand/logo/final/web (the Graphifai app icon). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Graphifai",
    short_name: "Graphifai",
    description: "Data science, start to finish.",
    start_url: "/",
    display: "standalone",
    background_color: "#F5F5F7",
    theme_color: "#0071E3",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
