import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep native SQLite binding external so Next.js server routes load it cleanly.
  serverExternalPackages: ["better-sqlite3"],
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  turbopack: {
    root: path.resolve(process.cwd()),
  },
};

export default nextConfig;
