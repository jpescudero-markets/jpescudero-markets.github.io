import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const estudios = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/estudios' }),
  schema: z.object({
    index: z.string(),
    title: z.string(),
    shortTitle: z.string(),
    summary: z.string(),
    tagline: z.string(),
    date: z.coerce.date(),
    featured: z.boolean().default(false),
    status: z.enum(['publicado', 'laboratorio', 'proximamente']).default('publicado'),
    dataStatus: z.enum(['demo-sintetica', 'verificado-motor']).default('demo-sintetica'),
    category: z.enum(['Velas y rachas', 'Aperturas', 'Volatilidad', 'Gaps', 'Microestructura']),
    plateTone: z.enum(['sage', 'slate', 'stone', 'charcoal']).default('sage'),
    plateKind: z.enum(['streak-reversal', 'opening-range', 'weekend-gap', 'volatility-clock']),
    timeframe: z.string(),
    universe: z.string(),
    headlineMetric: z.object({
      value: z.string(),
      label: z.string(),
      delta: z.string().optional(),
    }),
    tags: z.array(z.string()).default([]),
    notebookUrl: z.url().optional(),
    datasetPath: z.string().optional(),
    relatedSlugs: z.array(z.string()).default([]),
    accordions: z
      .array(
        z.object({
          title: z.string(),
          content: z.string(),
        })
      )
      .default([]),
    hasInteractiveLab: z.boolean().default(false),
    labId: z.enum(['streak-reversal-1m']).optional(),
  }),
});

export const collections = { estudios };
