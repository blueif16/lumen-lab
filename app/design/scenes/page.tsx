import type { Metadata } from "next";
import { SceneTable } from "./SceneTable";

// Drawings that the page works out from what is in them, to look at and step through by hand. They're the ones tests/frame/scenes.test.ts measures.
export const metadata: Metadata = { title: "Lumen Lab scenes" };
export default function ScenesPage() { return <SceneTable />; }
