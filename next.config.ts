import type { NextConfig } from "next";
import { buildCsp } from "./src/lib/security/csp";

const dev = process.env.NODE_ENV === "development";
const csp = buildCsp({ dev });
const paymentCsp = buildCsp({ dev, payment: true });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { remotePatterns: [] },
  experimental: {
    // upload de fotos pelo painel (a Netlify aceita até ~6 MB por requisição)
    serverActions: { bodySizeLimit: "5mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self), usb=(), interest-cohort=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
        ],
      },
      // uma CSP por página (duas no mesmo response se somariam e travariam o pagamento)
      { source: "/((?!checkout|pedido/).*)", headers: [{ key: "Content-Security-Policy", value: csp }] },
      { source: "/checkout", headers: [{ key: "Content-Security-Policy", value: paymentCsp }] },
      { source: "/pedido/:path*", headers: [{ key: "Content-Security-Policy", value: paymentCsp }] },
      { source: "/fotos/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};

export default nextConfig;
