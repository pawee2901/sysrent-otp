/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  corePlugins: { preflight: false }, // ไม่รีเซ็ต global เพื่อไม่ให้กระทบหน้าร้าน OTP ที่เขียน CSS เอง
  theme: { extend: { fontFamily: { sans: ['Inter', 'Mitr', 'sans-serif'] } } },
  plugins: [],
};
