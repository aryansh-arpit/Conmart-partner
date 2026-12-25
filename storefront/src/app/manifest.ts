import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Conmart",
    short_name: "Conmart",
    description: "Construction materials with fast delivery",
    start_url: "/",
    display: "standalone",
    background_color: "#10233f",
    theme_color: "#10233f",
    lang: "en",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
