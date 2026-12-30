import type { NextConfig } from "next";

/** The browser only talks to this site and to Supabase Auth. */
function supabaseOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "").origin;
  } catch {
    return "";
  }
}

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self' ${supabaseOrigin()}`.trim(),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Receipt photos are made smaller in the browser first; Vercel accepts up to 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async redirects() {
    return [
      {
        // The app's first address, before it was renamed. Keeps old invite links working.
        source: "/:path*",
        has: [{ type: "host", value: "splitpense.vercel.app" }],
        destination: "https://splitxpense-sg.vercel.app/:path*",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // `next dev` needs eval for its debugging tools, so there the policy only reports.
          {
            key:
              process.env.NODE_ENV === "development"
                ? "Content-Security-Policy-Report-Only"
                : "Content-Security-Policy",
            value: csp,
          },
          // Invite codes are in the URL: never send full URLs to other sites.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
        ],
      },
    ];
  },
};

export default nextConfig;
