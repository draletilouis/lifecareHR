import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Each tenant has its own address; locally that is <tenant>.localhost.
  allowedDevOrigins: ["*.localhost"],
};

export default nextConfig;
