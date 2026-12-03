/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#5E35B1',
          light: '#7E57C2',
          dark: '#4527A0',
        },
        income: {
          DEFAULT: '#26A69A',
          bright: '#10B981',
        },
        expense: {
          DEFAULT: '#EF4444',
          deep: '#E53935',
        },
        background: {
          light: '#F8FAFC',
          dark: '#0F172A',
        },
        card: {
          light: '#FFFFFF',
          dark: '#1E293B',
        },
      },
    },
  },
  plugins: [],
};
