/**
 * Vercel serverless entry point.
 *
 * Imports the Express app factory from src/app and exports the app WITHOUT
 * calling app.listen() — @vercel/node invokes the exported app as a
 * serverless function. The local/long-lived entry remains src/index.ts.
 *
 * This file lives outside src/ on purpose: the main tsconfig build
 * (src/index.ts → dist/) excludes it (see "exclude": ["api"] in
 * tsconfig.json), and @vercel/node transpiles it itself at deploy time.
 */
import { createApp } from '../src/app';

const app = createApp();

export default app;
