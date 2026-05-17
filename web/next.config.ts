import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow Firebase Auth's popup-based OAuth flow (signInWithPopup) to
  // communicate with its parent window. The default Cross-Origin-Opener-Policy
  // is "same-origin", which blocks the popup's window.closed polling and
  // causes signInWithPopup to hang in dev. "same-origin-allow-popups" keeps
  // the security guarantee for unrelated cross-origin contexts while letting
  // the auth popup talk to its opener.
  experimental: {
    serverComponentsExternalPackages: ["firebase-admin", "@google-cloud/firestore"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        ],
      },
    ];
  },
};

export default nextConfig;
