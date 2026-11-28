import { createApp } from './app';
import { config } from './config/env';
import { prisma } from './config/prisma';
import { logger } from './utils/logger';

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info(`SASS-Coach API listening on http://localhost:${config.port}`);
  logger.info(`Swagger docs: http://localhost:${config.port}/api/docs`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
