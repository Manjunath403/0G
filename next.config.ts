import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Disable source maps to prevent OneDrive OS error 426 when Turbopack reads
  // .map files from cloud-synced node_modules (pre-existing issue, not our code).
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        source: "/memory-capture",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, max-age=0, must-revalidate"
          }
        ]
      }
    ];
  },
  turbopack: {
    root: process.cwd()
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"]
  },
  // Disable source maps in webpack (applies to non-turbopack builds)
  webpack(config, { dev }) {
    if (dev) {
      config.devtool = false;
    }
    return config;
  }
};

export default nextConfig;
