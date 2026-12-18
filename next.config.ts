import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Standard browser protections on every response: no MIME sniffing, no framing by other sites (clickjacking), and no full page
  // address sent to other sites in the Referer header.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // org/project/authToken are all optional here on purpose: without them
  // (local dev, a PR build without the secret) the plugin just skips
  // source map upload instead of failing the build.
  silent: true,
  widenClientFileUpload: true,
});
