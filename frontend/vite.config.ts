import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      // Контракт API живе в gateway і є єдиним джерелом типів для обох сторін.
      '@contract': path.resolve(import.meta.dirname, '../gateway/src/navigation/navigation.contract.ts'),
      // Контракт лежить поза коренем і тягне свій zod — прив'язуємо його до
      // копії фронтенду, щоб у бандл не потрапили дві версії бібліотеки.
      zod: path.resolve(import.meta.dirname, './node_modules/zod'),
    },
  },
  server: {
    port: 5173,
    // Дозволяємо Vite читати файл контракту за межами кореня проєкту.
    fs: { allow: ['..'] },
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      // Socket.IO завжди ходить на /socket.io; неймспейс /telemetry
      // передається всередині рукостискання, а не в шляху.
      '/socket.io': { target: 'http://127.0.0.1:3000', ws: true },
    },
  },
});
