import type { Metadata } from "next";
import { Hanken_Grotesk, JetBrains_Mono } from "next/font/google";
import { copy } from "@/lib/copy";
import "./globals.css";

const ui = Hanken_Grotesk({ variable: "--font-ui", subsets: ["latin"] });
const label = JetBrains_Mono({ variable: "--font-label", subsets: ["latin"] });

export const metadata: Metadata = { title: copy.app.name, description: copy.app.description };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${label.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
