import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
  // Allow Firebase Auth's popup-based OAuth flow (signInWithPopup) to
  // communicate with its parent window. The default Cross-Origin-Opener-Policy
  // is "same-origin", which blocks the popup's window.closed polling and
  // causes signInWithPopup to hang in dev. "same-origin-allow-popups" keeps
  // the security guarantee for unrelated cross-origin contexts while letting
  // the auth popup talk to its opener.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          // Defense-in-depth security headers.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default withBundleAnalyzer(nextConfig);
