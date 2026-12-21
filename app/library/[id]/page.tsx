// A saved widget, opened alone: the whole window, in the look of the course it was made in.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { viewerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { getSavedWidget } from "@/lib/widgets/library";
import { Alone } from "./Alone";

export async function generateMetadata({ params }: PageProps<"/library/[id]">): Promise<Metadata> {
  const saved = getSavedWidget((await params).id, await viewerId());
  return { title: saved ? `${saved.title} · ${copy.app.name}` : copy.app.name };
}

export default async function SavedWidgetPage({ params }: PageProps<"/library/[id]">) {
  await connection(); // a person's own library, read on every visit
  const saved = getSavedWidget((await params).id, await viewerId()); // someone else's is a 404
  if (!saved) notFound();
  return <Alone id={saved.id} spec={saved.widget} tokens={saved.tokens} />;
}
