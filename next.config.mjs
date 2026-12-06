const isProd = process.env.NODE_ENV === "production";

// Baseline security headers for every response. Media served by the API additionally sets `Content-Security-Policy: sandbox`.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`, // Next.js inlines bootstrap scripts; tighten with nonces if you add a proxy that supports them
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

// The public marketing page loads two Google Fonts stylesheets; every other route keeps the strict policy above.
const landingCsp = csp.replace("style-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com").replace("font-src 'self' data:", "font-src 'self' data: https://fonts.gstatic.com");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), payment=(), usb=(), microphone=(self), display-capture=(self)" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Content-Security-Policy", value: csp },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["playwright", "playwright-core", "ffmpeg-static", "@ffprobe-installer/ffprobe", "pg"],
  poweredByHeader: false,
  async headers() {
    const withCsp = (value) => securityHeaders.map((h) => (h.key === "Content-Security-Policy" ? { ...h, value } : h));
    return [
      { source: "/((?!welcome|landing).*)", headers: securityHeaders },
      { source: "/welcome", headers: withCsp(landingCsp) },
      { source: "/landing/:path*", headers: withCsp(landingCsp) },
    ];
  },
  async rewrites() {
    return [{ source: "/welcome", destination: "/landing/index.html" }];
  },
};
export default nextConfig;
