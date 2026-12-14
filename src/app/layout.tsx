import { cookies } from "next/headers";
import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "CS2KZ Viewer",
  description: "Fast, modern CS2KZ dashboard and leaderboards viewer.",
  icons: {
    icon: "/kz-logo.png",
    shortcut: "/kz-logo.png",
    apple: "/kz-logo.png",
  },
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  const saved = (await cookies()).get("cs2kz_theme")?.value;
  const theme = saved === "white" ? "white" : "dark";
  return (
    <html lang="en" data-theme={theme}>
      <body><Shell initialTheme={theme}>{children}</Shell></body>
    </html>
  );
}
