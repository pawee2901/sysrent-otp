/** @type {import('next').NextConfig} */
const nextConfig = {
  // auto-update build ลงโฟลเดอร์แยก (NEXT_DIST_DIR) แล้วค่อยสลับ — เว็บที่รันอยู่ไม่พังระหว่าง build
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  serverExternalPackages: ['imapflow', 'mailparser'],
};
export default nextConfig;
