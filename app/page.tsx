import type { Metadata } from "next";
import { connection } from "next/server";
import { Home } from "@/components/site/Home";
import { Shell } from "@/components/site/Shell";
import { copy } from "@/lib/copy";

export const metadata: Metadata = { title: copy.search.title };

export default async function Main() {
  await connection(); // your courses are read for each visit
  return (
    <Shell at="home">
      <main><Home /></main>
    </Shell>
  );
}
