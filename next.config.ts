import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The statement PDF reads its fonts and logo from disk at run time. Tracing can't
  // see that through the PDF library, so they are named here or a Vercel
  // deployment would go out without them.
  outputFileTracingIncludes: {
    "/api/projects/*/statement": ["./assets/fonts/*.ttf", "./public/brand/carol-logo.png"],
  },
};

export default nextConfig;
