import type { NextConfig } from "next";

/** Sent with every page. The site needs the microphone (mock interviews) and
 * the location (commute, a job's address) for itself, and lends them to nobody.
 *
 * The policy keeps a page out of other sites' frames and stops it re-basing its
 * links or embedding another site's file. `blob:` is the CV viewer: Chrome treats
 * its PDF as an object. There is no `script-src`, because Next writes its own
 * scripts into every page and one would stop the site from starting. */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'self' blob:" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // The face finder of a video interview: 10 MB, and its folder is its version.
      {
        source: "/face-detection/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  images: {
    qualities: [75, 90],
  },
};

export default nextConfig;
