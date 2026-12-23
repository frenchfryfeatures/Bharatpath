import type { NextConfig } from "next";

/** Sent with every page. The site needs the microphone (mock interviews) and
 * the location (commute, a job's address) for itself, and lends them to nobody. */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  images: {
    qualities: [75, 90],
  },
};

export default nextConfig;
