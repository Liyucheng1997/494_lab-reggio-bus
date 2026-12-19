import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import { sizeScript } from "@/lib/scale";
export const metadata: Metadata = {
  icons: {
    icon: {
      url: "/favicon.svg?v=arrival",
      type: "image/svg+xml",
      sizes: "any",
    },
    apple: {
      url: "/bus-180.png?v=arrival",
      sizes: "180x180",
      type: "image/png",
    },
  },
  title: "Reggio Bus Live · 雷焦实时公交",
  description: "Reggio Emilia · SETA live bus map and departures",
  appleWebApp: { capable: true, title: "Reggio Bus" },
  // Personal, non-commercial use of the BusOne feeds: keep the site out of search results.
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fffdf6",
  viewportFit: "cover",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <script dangerouslySetInnerHTML={{ __html: sizeScript }} />
        {children}
      </body>
    </html>
  );
}
