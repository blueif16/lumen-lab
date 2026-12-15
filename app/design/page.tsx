import type { Metadata } from "next";
import { Lexend } from "next/font/google";
import { Lab } from "./Lab";
import { LOOKS, SCREENS, type Look, type Screen } from "./options";
import "./design.css";

// The UI workbench: every screen with sample data and no model calls, so the look can be settled on its own.
export const metadata: Metadata = { title: "LearnEase UI" };
const lexend = Lexend({ variable: "--font-lab", subsets: ["latin"] });

export default async function DesignPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const look = (LOOKS.some((l) => l.id === q.look) ? q.look : "garden") as Look;
  const screen = (SCREENS.some((s) => s.id === q.screen) ? q.screen : "learn") as Screen;
  return <div className={lexend.variable}><Lab key={`${look}-${screen}`} look={look} screen={screen} bare={q.bare !== undefined} /></div>;
}
