/**
 * A frame's own policy can't stop it from leaving for another address (`location = …`): only the page that holds it can.
 * This policy says that nothing on the page may load a frame by URL. Slides are srcdoc, which it doesn't apply to.
 */
export function forbidFrameNavigation() {
  if (framesForbidden()) return;
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = "frame-src 'none'";
  meta.dataset.slideFrame = "";
  document.head.append(meta);
}

/** A slide was shown in this tab and there was no page load since. The policy can't be lifted, so a box that needs a frame by URL can't have one. */
export const framesForbidden = () => typeof document !== "undefined" && !!document.head.querySelector("meta[data-slide-frame]");
