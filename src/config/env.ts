import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  DATABASE_URL: z.string().url(),
  OPENAI_API_KEY: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  ADMIN_TOKEN: z.string().min(8),
  INDEX_ON_STARTUP: z.stringbool().default(true),
  SELF_API_BASE_URL: z.string().url().default('http://localhost:4000/api'),
});

export const env = Env.parse(process.env);
export type AppEnv = z.infer<typeof Env>;
