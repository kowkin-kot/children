import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const badgeAssets = path.resolve(__dirname, 'assets/badges');
          const distBadgeAssets = path.resolve(distDir, 'assets/badges');
          if (fs.existsSync(distDir) && fs.existsSync(badgeAssets)) {
            fs.cpSync(badgeAssets, distBadgeAssets, {recursive: true, force: true});
          }
          const visionAssets = path.resolve(__dirname, 'assets/vision');
          const distVisionAssets = path.resolve(distDir, 'assets/vision');
          if (fs.existsSync(distDir) && fs.existsSync(visionAssets)) {
            fs.cpSync(visionAssets, distVisionAssets, {recursive: true, force: true});
          }
          for (const staticFile of ['sw.js', 'manifest.json']) {
            const srcFile = path.resolve(__dirname, staticFile);
            const destFile = path.resolve(distDir, staticFile);
            if (fs.existsSync(distDir) && fs.existsSync(srcFile)) {
              fs.copyFileSync(srcFile, destFile);
            }
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          admin: path.resolve(__dirname, 'admin.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
