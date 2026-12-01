import { customType, timestamp } from 'drizzle-orm/pg-core';

export const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});

export const citext = customType<{ data: string }>({
  dataType: () => 'citext',
});

export const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
