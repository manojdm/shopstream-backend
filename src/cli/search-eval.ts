process.env.INDEX_ON_STARTUP = 'false';

void import('./search-eval-main').catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
