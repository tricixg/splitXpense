import type { Metadata, Viewport } from "next";
import { getTheme } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SplitXpense", template: "%s · SplitXpense" },
  description: "Share expenses with friends and see who owes whom.",
};

export async function generateViewport(): Promise<Viewport> {
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: (await getTheme()) === "dark" ? "#11181a" : "#f4f1e8",
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme={await getTheme()}>
      <body>{children}</body>
    </html>
  );
}
