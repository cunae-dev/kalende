import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Build web servi par Fastify (connect-src 'self'). L'ancien build Capacitor (#44) est retiré :
// l'app mobile est en React Native et ne passe pas par Vite. __KALENDE_MOBILE__ reste faux ici ;
// l'app React Native le met à vrai elle-même (mobile/src/boot.ts) pour le code partagé.
export default defineConfig({
  define: { __KALENDE_MOBILE__: 'false' },
  plugins: [sveltekit({
    adapter: adapter({ fallback: 'index.html' }),
    csp: {
      mode: 'hash',
      directives: {
        'default-src': ['none'],
        'script-src': ['self'],
        'style-src': ['self'],
        // Style de l'annonceur accessible ajouté par SvelteKit.
        'style-src-attr': ['unsafe-hashes', 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='],
        'connect-src': ['self'],
        // blob: pour les icônes des abonnements (#52), lues avec le jeton de session.
        'img-src': ['self', 'blob:'],
        // Police Manrope servie par Kalende (#42), web et app mobile.
        'font-src': ['self'],
        // Manifeste de l'application installable (#18).
        'manifest-src': ['self'],
        'base-uri': ['none'],
        'form-action': ['self'],
      },
    },
  })],
  server: {
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
