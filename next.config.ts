import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Only the Docker image needs the standalone server; `next start` does not support it.
  output: process.env.BUILD_STANDALONE ? 'standalone' : undefined,
  serverExternalPackages: ['@libsql/client', 'libsql'],
};

export default nextConfig;
