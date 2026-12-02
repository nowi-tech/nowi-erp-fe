import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import path from 'node:path';

const sentryDsn = process.env.SENTRY_DSN || process.env.VITE_SENTRY_DSN || '';
const release = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VITE_APP_VERSION || '';
const escHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default defineConfig(({ mode }) => {
  // Per-deployment identity: each factory is its own Vercel project on this one codebase.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const appName = env.VITE_APP_NAME || 'NOWI';
  const logoUrl = env.VITE_LOGO_URL || '';
  // Nowi (no name set) keeps its logo; another deployment without a logo shows its name as text.
  const textLogo = !logoUrl && !!env.VITE_APP_NAME;

  return {
    build: {
      sourcemap: 'hidden',
    },
    define: {
      'import.meta.env.VITE_SENTRY_DSN': JSON.stringify(sentryDsn),
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(release),
      'import.meta.env.VITE_APP_NAME': JSON.stringify(appName),
      'import.meta.env.VITE_LOGO_URL': JSON.stringify(textLogo ? '' : logoUrl || '/logo-bg-removed.png'),
    },
    plugins: [
      react(),
      {
        name: 'instance-brand',
        transformIndexHtml: (html) => {
          const out = html.replaceAll('NOWI', escHtml(appName));
          if (logoUrl) return out.replace(/\/logo-(bg-removed|light)\.png/g, escHtml(logoUrl));
          if (!textLogo) return out;
          return out
            .replace(/<link\s+rel="icon"[^>]*\/>/g, '')
            .replace(/<img\s+src="\/logo-bg-removed\.png"[^>]*\/>/, `<span style="font-size: 28px; font-weight: 600; color: #14213d">${escHtml(appName)}</span>`);
        },
      },
      sentryVitePlugin({
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        authToken: process.env.SENTRY_AUTH_TOKEN,
        release: release ? { name: release } : undefined,
        disable: !process.env.SENTRY_AUTH_TOKEN,
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
