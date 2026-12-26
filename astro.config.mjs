// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import { unified } from '@astrojs/markdown-remark';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

export default defineConfig({
  site: 'https://jpescudero-markets.github.io',
  integrations: [mdx()],
  redirects: {
    '/estudios': '/studies',
    '/cartera': '/portfolio',
    '/contacto': '/contact',
    '/estudios/siete-velas-rojas-1m': '/studies/seven-red-candles-1m',
    '/estudios/apertura-rango-volatilidad': '/studies/opening-range-breakout',
    '/estudios/huecos-fin-de-semana': '/studies/weekend-gaps',
    '/estudios/clustering-volatilidad-intradia': '/studies/intraday-volatility-clock',
  },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeKatex],
    }),
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
