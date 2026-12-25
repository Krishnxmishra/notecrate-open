import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Pin the workspace root to this app, so a stray lockfile in a parent
  // folder can't change it.
  turbopack: {
    root: path.join(__dirname),
  },
};

export default nextConfig;
