import type { Metadata } from "next";
import { JetBrains_Mono, Lexend } from "next/font/google";
import { TourOnPages } from "@/components/tour/TourOnPages";
import { copy } from "@/lib/copy";
import "./globals.css";

const ui = Lexend({ variable: "--font-ui", subsets: ["latin"] });
const code = JetBrains_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = { title: copy.app.name, description: copy.app.description };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${code.variable} antialiased`}>
      <body>{children}<TourOnPages /></body>
    </html>
  );
}
