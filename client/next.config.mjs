/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker image (client/Dockerfile): a self-contained server in .next/standalone.
  ...(process.env.BUILD_STANDALONE === '1' && { output: 'standalone' }),
  // On Vercel, the browser calls this site's own /api (https), and Vercel forwards it
  // to the Express server (API_ORIGIN, e.g. http://<server-ip>:5050). No CORS, no mixed
  // content, no domain needed for the API. Webhooks (Stripe, Vapi) use the same path.
  async rewrites() {
    if (!process.env.API_ORIGIN) return [];
    return [{ source: '/api/:path*', destination: `${process.env.API_ORIGIN}/api/:path*` }];
  },
  async headers() {
    return [
      {
        // Only the chat widget may be shown inside other websites. Everything else refuses
        // to be framed, so nobody can trick a logged-in owner into clicking hidden buttons.
        source: '/((?!widget/).*)',
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }],
      },
    ];
  },
};

export default nextConfig;
