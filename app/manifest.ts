import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Reggio Bus Live",
    short_name: "Reggio Bus",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [192, 512].map((size) => ({
      src: "/bus-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    })),
  };
}
