/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["playwright", "playwright-core", "ffmpeg-static", "@ffprobe-installer/ffprobe", "pg"],
  poweredByHeader: false,
};
export default nextConfig;
