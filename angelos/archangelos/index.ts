#!/usr/bin/env node

import { Command } from 'commander';
import dotenv from 'dotenv';
import { existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const VERSION = '0.1.0';

function loadEnv(): void {
  // Try loading from cwd first, then from package root
  const envPaths = [
    resolve(process.cwd(), '.env'),
    resolve(__dirname, '..', '.env'),
  ];

  for (const envPath of envPaths) {
    if (existsSync(envPath)) {
      dotenv.config({ path: envPath });
      return;
    }
  }

  console.warn('[lepton-relay] Warning: No .env file found — using defaults');
}

function acquireWakeLock(): void {
  try {
    execSync('termux-wake-lock lepton-relay', { stdio: 'ignore' });
  } catch {
    // Silent fallback — not running on Termux
  }
}

function releaseWakeLock(): void {
  try {
    execSync('termux-wake-unlock lepton-relay', { stdio: 'ignore' });
  } catch {
    // Silent fallback
  }
}

function printBanner(port: number): void {
  const border = '═'.repeat(36);
  console.log(`
╔${border}╗
║     Lepton Relay v${VERSION.padEnd(17)}║
║     Server running on port ${String(port).padEnd(13)}║
║     Dashboard: http://0.0.0.0:${port}/dashboard${' '.repeat(Math.max(0, 10 - String(port).length))}║
╚${border}╝
`);
}

const program = new Command();

program
  .name('lepton-relay')
  .description('Termux relay serving content behind x402 nanopayments')
  .version(VERSION);

program
  .command('start')
  .description('Start the Lepton Relay server')
  .option('-p, --port <number>', 'Port to listen on (overrides .env)', parseInt)
  .action(async (options: { port?: number }) => {
    loadEnv();

    const port = options.port ?? parseInt(process.env.PORT ?? '3000', 10);

    acquireWakeLock();

    try {
      const { startServer } = await import('./server.js');
      await startServer(port);

      printBanner(port);

      // Graceful shutdown
      const shutdown = (signal: string) => {
        console.log(`\n[lepton-relay] Received ${signal}, shutting down...`);
        releaseWakeLock();
        process.exit(0);
      };

      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[lepton-relay] Failed to start server: ${message}`);
      releaseWakeLock();
      process.exit(1);
    }
  });

program.parse(process.argv);
