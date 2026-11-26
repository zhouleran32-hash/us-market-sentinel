import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep native SQLite and server-only market/Excel parsers external cleanly.
  serverExternalPackages: ["better-sqlite3", "yahoo-finance2", "xlsx"],
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  devIndicators: false,
  turbopack: {
    root: path.resolve(process.cwd()),
  },
};

export default nextConfig;
