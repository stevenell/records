// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://records.dustandstars.space',
  output: 'server',
  adapter: cloudflare({
    // Expose D1/R2/env bindings during `astro dev` via a local Miniflare proxy.
    platformProxy: { enabled: true },
    imageService: 'passthrough',
  }),
});
