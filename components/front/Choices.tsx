"use client";
// Under the live demo: the tutorial, or the demo video in an overlay. Until public/video/demo.mp4 exists, the overlay says the
// video is coming (docs/design/front.md).
import Link from "next/link";
import { useRef } from "react";
import { copy } from "@/lib/copy";

const w = copy.front;

export function Choices({ video }: { video: string | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const close = () => { player.current?.pause(); dialog.current?.close(); };
  return (
    <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6" data-front="choices">
      <Link href="/tour" className="f-go f-go-on" data-front="tutorial" data-help="tutorial">
        {w.tutorial}
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </Link>
      <button type="button" className="f-go f-go-plain cursor-pointer" data-front="video" data-help="video"
        onClick={() => { dialog.current?.showModal(); void player.current?.play().catch(() => {}); }}>
        <span className="f-play" aria-hidden><svg width="14" height="14" viewBox="0 0 14 14"><path d="M3.5 1.8v10.4L12 7z" fill="currentColor" /></svg></span>
        {w.video}
      </button>
      <dialog ref={dialog} aria-label={w.videoTitle} className="f-dialog" onClick={(e) => { if (e.target === e.currentTarget) close(); }} onClose={() => player.current?.pause()}>
        <div className="overflow-hidden rounded-[28px] bg-paper text-navy">
          {video
            ? <video ref={player} src={video} controls playsInline className="block aspect-video w-full bg-navy" />
            : <p className="grid aspect-video place-items-center px-8 text-center text-[clamp(1.4rem,3vw,2.2rem)] font-medium tracking-tight">{w.videoSoon}</p>}
          <div className="flex justify-end px-5 py-4">
            <button type="button" onClick={close} className="f-go f-go-plain h-12! cursor-pointer px-6! text-[17px]!">{w.close}</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
