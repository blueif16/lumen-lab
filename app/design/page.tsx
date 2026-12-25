import type { Metadata } from "next";
import { Parts } from "./Parts";

// The UI page: the app's own parts in every state, with sample data and no model calls. Edit a part and it changes here too.
export const metadata: Metadata = { title: "Lumen Lab UI" };
export default function DesignPage() { return <Parts />; }
