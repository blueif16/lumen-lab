import type { Metadata } from "next";
import { GameTable } from "./GameTable";

// Quizzes and card games to try by hand. They were written by the live model about the VLA deck on Dec 16, and checked as usual.
export const metadata: Metadata = { title: "LearnEase games" };
export default function GamesPage() { return <GameTable />; }
