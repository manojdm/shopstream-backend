process.env.INDEX_ON_STARTUP = 'false';

void import('./reindex-main').catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
