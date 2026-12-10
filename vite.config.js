import { defineConfig, loadEnv } from 'vite';
import process from 'node:process';
import react from '@vitejs/plugin-react';

// Customer account credentials are resolved by the validated server route only.
const publicNames = [
  'VITE_PAYMENTS_PROVIDER', 'VITE_STRIPE_PUBLISHABLE_KEY', 'VITE_CHECKOUT_API_BASE',
  'VITE_GA_MEASUREMENT_ID', 'VITE_CLARITY_PROJECT_ID', 'VITE_ANALYTICS_DEBUG',
];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    envPrefix: [],
    define: Object.fromEntries(publicNames.map(name => [
      'import.meta.env.' + name, JSON.stringify(env[name] || ''),
    ])),
    plugins: [react()],
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            helmet: ['react-helmet-async'],
          },
        },
      },
    },
    server: { port: 3000, open: true },
    preview: { allowedHosts: ['127.0.0.1', 'localhost'] },
  };
});
