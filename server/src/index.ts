import { createApp } from './app.js';

async function main(): Promise<void> {
  const { app, db, dictCtx, config } = await createApp();

  const server = app.listen(config.port, () => {
    console.log(
      `Japanese Reader server listening on http://0.0.0.0:${config.port} (db=${db.driver})`,
    );
  });

  function shutdown(signal: string): void {
    console.log(`Received ${signal}, shutting down...`);
    server.close(() => {
      dictCtx.close();
      db.close();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
