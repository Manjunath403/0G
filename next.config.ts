import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Disable source maps to prevent OneDrive OS error 426/404 when Turbopack reads
  // .map or -src.js files from cloud-synced node_modules (pre-existing issue).
  productionBrowserSourceMaps: false,
  // Leaflet must not be processed server-side (it uses window/document)
  serverExternalPackages: ["leaflet"],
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
    root: process.cwd(),
    // Alias leaflet to its minified build to avoid reading leaflet-src.js
    // (leaflet-src.js is the large dev source file that OneDrive may not sync)
    resolveAlias: {
      leaflet: "leaflet/dist/leaflet.js",
    },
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

