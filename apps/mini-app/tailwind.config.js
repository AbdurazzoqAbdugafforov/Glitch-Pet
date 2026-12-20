/** @type {import('tailwindcss').Config} */
// Notcoin-inspired dark gold theme: pure obsidian black, warm radial gold glow,
// frosted glass surfaces, and metallic gold primary accents.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#FFFFFF', soft: '#A1A1AA', faint: '#63636A' },
        cream: '#000000',
        gold: {
          light: '#FFE57F',
          DEFAULT: '#FFB800',
          deep: '#E68A00',
          glow: 'rgba(255, 184, 0, 0.28)',
        },
        night: {
          DEFAULT: '#000000',
          deep: '#070708',
          surface: '#141416',
          raised: '#1E1E22',
          line: 'rgba(255, 255, 255, 0.09)',
        },
        candy: {
          green: '#34C759',
          greenDark: '#24A148',
          pink: '#FF5C8A',
          pinkDark: '#E04472',
          yellow: '#FFB800',
          yellowDark: '#E68A00',
          blue: '#38BDF8',
          blueDark: '#0284C7',
          purple: '#A78BFA',
          purpleDark: '#7C3AED',
          orange: '#FF9500',
          orangeDark: '#CC7700',
          red: '#FF453A',
        },
      },
      fontFamily: {
        display: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'system-ui', 'sans-serif'],
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        chunky: '0 8px 28px -8px rgba(0, 0, 0, 0.75)',
        pop: '0 -1px 0 0 rgba(255, 255, 255, 0.1)',
        glow: '0 0 60px rgba(255, 184, 0, 0.25)',
        gold: '0 8px 24px -6px rgba(255, 184, 0, 0.45)',
      },
    },
  },
  plugins: [],
};
