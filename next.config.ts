import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite ships WebAssembly files, so Next must load it from node_modules instead of bundling it.
  serverExternalPackages: ["@electric-sql/pglite", "exceljs", "pdf-lib", "nodemailer"],
};

export default nextConfig;
