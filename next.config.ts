import type { NextConfig } from "next";

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  {
    protocol: "https",
    hostname: "images.pexels.com",
    pathname: "/**",
  },
  {
    protocol: "https",
    hostname: "*.supabase.co",
    pathname: "/**",
  },
];

// Also allow custom Supabase domains if configured via NEXT_PUBLIC_SUPABASE_URL
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (supabaseUrl) {
  try {
    const { hostname } = new URL(supabaseUrl);
    if (hostname && !hostname.endsWith(".supabase.co")) {
      remotePatterns.push({
        protocol: "https",
        hostname,
        pathname: "/**",
      });
    }
  } catch {
    // Ignore invalid URL during build
  }
}

const nextConfig: NextConfig = {
  images: {
    remotePatterns,
  },
};

export default nextConfig;
