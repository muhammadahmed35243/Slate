/** @type {import('next').NextConfig} */
const nextConfig = {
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
