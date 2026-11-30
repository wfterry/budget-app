import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';

const config: NextConfig = {
  // Production is a static export into dist/, which the Fastify API serves (see apps/api/src/server.ts).
  ...(isDev ? {} : { output: 'export' as const, distDir: 'dist' }),
  // Each page exports as <route>/index.html, which Fastify serves for /route/ (it redirects /route there).
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ['@budget/shared'],
  // `next dev` only: forward API calls to the Fastify server, like Vite's proxy did.
  ...(isDev
    ? { rewrites: async () => [{ source: '/api/:path*', destination: 'http://localhost:3000/api/:path*' }] }
    : {}),
};

export default config;
