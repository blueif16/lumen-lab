"use client";
// How a widget's frame reaches the page's widget hub (lib/widgets/live.ts) without every component between them passing it
// on: the board provides it, and each WidgetFrame inside attaches itself under its id. A frame outside any board (the library,
// the dev gallery, a widget opened alone) has none, and works as before.
import { createContext } from "react";
import type { WidgetHub } from "@/lib/widgets/live";

export const WidgetChannel = createContext<WidgetHub | null>(null);
