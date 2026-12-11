// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig, fontProviders } from 'astro/config';

// https://astro.build/config
export default defineConfig({
	site: 'https://hermes-tutorials.dev',
	integrations: [
		mdx(),
		sitemap({
			// Tag listing pages are noindex (see src/pages/tags/[tag].astro): 228 of them were
			// 36% of indexed URLs at 0.40% CTR. A noindex URL must not sit in the sitemap, which
			// listed 261 tag URLs of 496 total. The /tags/ hub itself stays indexable.
			filter: (page) => {
				const path = new URL(page).pathname;
				if (path === '/tags/') return true;
				return !path.startsWith('/tags/');
			},
		}),
	],
	fonts: [
		{
			provider: fontProviders.local(),
			name: 'Atkinson',
			cssVariable: '--font-atkinson',
			fallbacks: ['sans-serif'],
			options: {
				variants: [
					{
						src: ['./src/assets/fonts/atkinson-regular.woff'],
						weight: 400,
						style: 'normal',
						display: 'swap',
					},
					{
						src: ['./src/assets/fonts/atkinson-bold.woff'],
						weight: 700,
						style: 'normal',
						display: 'swap',
					},
				],
			},
		},
	],
});
