import type { Metadata } from "next";
import { GameTable } from "./GameTable";

// Quizzes and card games to try by hand. They were written by the live model about the VLA deck on Dec 16, and checked as usual.
// Spot the mistake and Guess first came later, when no model could be asked, so those four are written by hand.
export const metadata: Metadata = { title: "LearnEase games" };
export default function GamesPage() { return <GameTable />; }
