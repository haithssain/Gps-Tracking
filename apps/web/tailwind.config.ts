import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: 'var(--brand-primary)',
        ink: '#122033',
        muted: '#718097',
        surface: '#ffffff',
        canvas: '#f3f6fa',
      },
      boxShadow: {
        panel: '0 12px 35px rgba(15, 32, 54, .06)',
      },
    },
  },
  plugins: [],
};

export default config;
