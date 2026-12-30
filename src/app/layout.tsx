import type { Metadata } from "next";
import "./globals.css";
import AppShell from "@/components/app-shell";
import PwaRegister from "@/components/pwa-register";

export const metadata: Metadata = {
  title: "Spend Buddy, personal finance",
  description: "Local-first personal finance for everyday spending.",
  applicationName: "Spend Buddy",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/icon-192x192.png",
    apple: "/icons/icon-192x192.png",
  },
  appleWebApp: { capable: true, title: "Spend Buddy", statusBarStyle: "black-translucent" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <PwaRegister />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
