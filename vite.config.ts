import { defineConfig } from 'vite';

// Khi phát triển: Vite (cổng 5173) chuyển tiếp /ws sang server game (cổng 2567),
// nên điện thoại chỉ cần mở 1 địa chỉ duy nhất.
const proxy = {
  '/ws': { target: 'ws://localhost:2567', ws: true },
  '/api': { target: 'http://localhost:2567' },
};

export default defineConfig({
  server: { host: true, proxy },
  preview: { host: true, proxy },
});
