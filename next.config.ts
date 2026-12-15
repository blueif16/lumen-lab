import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false, // the badge sits on top of our toolbar
  serverExternalPackages: ["better-sqlite3", "playwright"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
