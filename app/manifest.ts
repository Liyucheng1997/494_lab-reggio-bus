import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Reggio Bus Live",
    short_name: "Reggio Bus",
    start_url: "/",
    display: "standalone",
    background_color: "#fffdf6",
    theme_color: "#fffdf6",
    icons: [
      ...[192, 512].map((size) => ({
        src: "/bus-" + size + ".png?v=arrival",
        sizes: size + "x" + size,
        type: "image/png",
      })),
      {
        src: "/bus-maskable-512.png?v=arrival",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
