/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: '25mb' },
    serverComponentsExternalPackages: ['@electric-sql/pglite'],
  },
};
export default nextConfig;
