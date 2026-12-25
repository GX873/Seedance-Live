/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        th: Object.fromEntries([
          'accent', 'accent-dim', 'bg-base', 'bg-panel', 'bg-elevated', 'border',
          'text-primary', 'text-secondary', 'text-muted', 'success', 'warning', 'error', 'on-accent', 'overlay',
        ].map(key => [key, 'var(--th-' + key + ')'])),
      },
      fontFamily: {
        sans: ['"Avenir Next"', '"Segoe UI Variable Text"', '"Segoe UI"', '"PingFang SC"', '"Microsoft YaHei UI"', '"Noto Sans SC"', 'sans-serif'],
        mono: ['"SFMono-Regular"', 'Consolas', 'monospace'],
      },
    },
  },
}
