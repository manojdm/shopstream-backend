process.env.INDEX_ON_STARTUP = 'false';

void import('./generate-complements-main').catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
