import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The tool can be opened on either loopback name; the canvas frame always uses the other one.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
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
