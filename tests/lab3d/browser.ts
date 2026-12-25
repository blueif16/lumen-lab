// The browser the 3D labs are looked at in. By itself it draws on the processor, which runs anywhere and is slow: a flight of
// the camera takes seconds there. GPU=1 draws on the graphics card, for speed and movement as a student gets them. Under WSL
// that needs a full Chromium (CHROME=<path>, or any that Playwright has installed) and a screen:
//   GPU=1 xvfb-run -a -s "-screen 0 1600x1300x24" pnpm tsx tests/lab3d/look.ts …
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";

function fullChromium(): string | undefined {
  if (process.env.CHROME) return process.env.CHROME;
  const kept = join(homedir(), ".cache/ms-playwright");
  if (!existsSync(kept)) return undefined;
  return readdirSync(kept).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
    .flatMap((d) => ["chrome-linux64/chrome", "chrome-linux/chrome"].map((f) => join(kept, d, f))).find(existsSync);
}

export async function openBrowser(args: string[] = []): Promise<Browser> {
  if (!process.env.GPU) return chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", ...args] });
  const env = { ...process.env };
  delete env.WAYLAND_DISPLAY; // else its window opens on the desktop
  return chromium.launch({
    headless: false,
    executablePath: fullChromium(),
    args: ["--use-gl=angle", "--use-angle=gl", "--ignore-gpu-blocklist", "--ozone-platform=x11", ...args],
    env: { ...env, GALLIUM_DRIVER: "d3d12", MESA_D3D12_DEFAULT_ADAPTER_NAME: process.env.GPU_NAME ?? "NVIDIA", LD_LIBRARY_PATH: "/usr/lib/wsl/lib" } as Record<string, string>,
  });
}
