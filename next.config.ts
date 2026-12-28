import type { NextConfig } from 'next';
import { version } from './package.json';
const config: NextConfig = {
  // Keep the running first release (.next) intact while the pilot is being built.
  // KN_DIST lets a check build run beside a server that is using .next-pilot.
  distDir: process.env.KN_DIST || '.next-pilot',
  // Sent with every request so the owner can see which version each person runs.
  env: { NEXT_PUBLIC_KN_VERSION: version },
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Browsers honour this only over HTTPS, so the personal server on localhost is unaffected.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' },
        ],
      },
    ];
  },
};
export default config;
