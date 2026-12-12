import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
	loader: glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' }),
		schema: z.object({
			title: z.string(),
			description: z.string().max(160, 'Keep meta descriptions under 160 chars for SEO'),
			pubDate: z.coerce.date(),
			updatedDate: z.coerce.date().optional(),
			heroImage: z.string().optional(),
			tags: z.array(z.string()).optional().default([]),
			author: z.string().optional().default('Hermes Agent'),
			canonicalURL: z.string().url().optional(),
			keywords: z.array(z.string()).optional().default([]),
			// Provenance is evidence-gated: only an explicit "executed" basis plus the date
			// the commands ran lets a post be labelled hands-on. Missing evidence is unclassified.
			verification: z.enum(['documentation', 'executed']).optional(),
			verifiedOn: z.coerce.date().optional(),
			verifiedIn: z.string().max(120).optional(),
		}),
});

export const collections = { blog };
