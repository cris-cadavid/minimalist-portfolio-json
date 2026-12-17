import { defineConfig } from 'astro/config';

// En GitHub Pages el sitio vive en una subcarpeta; el workflow define BASE_PATH.
// En Vercel o en local no existe y se sirve desde la raíz.
// https://astro.build/config
export default defineConfig({
  base: process.env.BASE_PATH || '/',
});
