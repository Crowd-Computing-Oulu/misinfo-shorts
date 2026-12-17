import type { MetadataRoute } from "next";

// Web app manifest, served at /manifest.webmanifest and linked from the root
// layout. This plus the icons is what makes the study installable from the
// browser menu on Android and iOS; there is no service worker on purpose,
// a cached page in a running study is worse than a reload.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Evaluating Online Information",
    short_name: "Info Study",
    description: "University research study",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f6f8",
    theme_color: "#f4f6f8",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
