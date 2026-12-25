// A saved thing, opened alone: the whole window, a widget playable, or what he wrote or drew on a sheet
// of the board's.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { viewerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { getSaved, type SavedOne } from "@/lib/widgets/library";
import { WORDS } from "../words";
import { Alone } from "./Alone";

const nameOf = ({ title, kind }: SavedOne) => title || WORDS.kind[kind];

export async function generateMetadata({ params }: PageProps<"/library/[id]">): Promise<Metadata> {
  const saved = await getSaved((await params).id, await viewerId());
  return { title: saved ? `${nameOf(saved)} · ${copy.app.name}` : copy.app.name };
}

export default async function SavedPage({ params }: PageProps<"/library/[id]">) {
  await connection(); // a person's own library, read on every visit
  const saved = await getSaved((await params).id, await viewerId()); // someone else's is a 404
  if (!saved) notFound();
  return <Alone id={saved.id} name={nameOf(saved)} thing={saved.thing} />;
}
