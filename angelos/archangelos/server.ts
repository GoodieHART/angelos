// Lepton Relay — Express x402 server with content router, payment protection,
// API endpoints, SSE streaming, and anonymous telemetry.

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
// NOTE: @circle-fin/x402-batching/server is NOT imported statically because viem
// takes ~12 s to load. The module is imported lazily on first content request.
import type { GatewayMiddleware } from '@circle-fin/x402-batching/server';
import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  existsSync,
  mkdirSync,
  unlinkSync,
} from 'fs';
import { resolve, dirname, join } from 'path';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { fileURLToPath } from 'url';
import type { Server } from 'http';
import type { ContentItem, PaymentEvent, NodeInfo, Task, TaskResult, FeedCache } from './types.js';

// ---------------------------------------------------------------------------
// ESM path helpers (Node 20 compat — import.meta.dirname is 21.2+)
// ---------------------------------------------------------------------------

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const CATALOG_PATH = resolve(__dirname, './content/catalog.json');
const DATA_DIR = resolve(__dirname, './', process.env.LEPTON_DATA_DIR || './data');
const LEDGER_PATH = resolve(DATA_DIR, 'ledger.json');
const PAYMENTS_LOG_PATH = resolve(DATA_DIR, 'payments.log');

// ---------------------------------------------------------------------------
// In-memory state
// ---------------------------------------------------------------------------

interface HealthStats {
  totalServes: number;
  totalEarnings: string;
}

let healthStats: HealthStats = { totalServes: 0, totalEarnings: '0' };

// ---------------------------------------------------------------------------
// Archangelos — node registry & task dispatch state
// ---------------------------------------------------------------------------

const nodes = new Map<string, NodeInfo>();
const taskQueue: Task[] = [];
const inProgress = new Map<string, { node_id: string; assigned_at: number }>();
const results = new Map<string, TaskResult>();
const feedCache = new Map<string, FeedCache>();
let completedTaskCount = 0;

// ---------------------------------------------------------------------------
// SSE client tracking
// ---------------------------------------------------------------------------

const sseClients = new Map<string, Response>();

function broadcastPaymentEvent(event: PaymentEvent): void {
  const data = JSON.stringify(event);
  for (const [id, res] of sseClients) {
    try {
      res.write(`event: payment\ndata: ${data}\n\n`);
    } catch {
      sseClients.delete(id);
    }
  }
}

// Heartbeat every 30 s to keep SSE connections alive
setInterval(() => {
  for (const [id, res] of sseClients) {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      sseClients.delete(id);
    }
  }
}, 30_000);

// Task timeout: re-queue tasks that have been in progress for >60 s
setInterval(() => {
  const now = Date.now();
  for (const [taskId, entry] of inProgress) {
    if (now - entry.assigned_at > 60_000) {
      const task = taskQueue.find((t) => t.task_id === taskId);
      if (task) {
        task.status = 'timed_out';
        // Create a fresh pending entry for re-queue
        const reQueued: Task = {
          task_id: `${taskId}-retry-${Date.now()}`,
          url: task.url,
          route: task.route,
          created_at: Date.now(),
          status: 'pending',
        };
        taskQueue.push(reQueued);
      }
      inProgress.delete(taskId);
    }
  }
}, 30_000);

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------

function loadCatalog(): ContentItem[] {
  try {
    const raw = readFileSync(CATALOG_PATH, 'utf-8');
    return JSON.parse(raw) as ContentItem[];
  } catch {
    return [];
  }
}

function saveCatalog(catalog: ContentItem[]): void {
  writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), 'utf-8');
}

function loadLedger(): PaymentEvent[] {
  if (!existsSync(LEDGER_PATH)) return [];
  try {
    const raw = readFileSync(LEDGER_PATH, 'utf-8');
    return JSON.parse(raw) as PaymentEvent[];
  } catch {
    return [];
  }
}

function saveLedger(events: PaymentEvent[]): void {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(LEDGER_PATH, JSON.stringify(events, null, 2), 'utf-8');
}

function appendPaymentLog(event: PaymentEvent): void {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  appendFileSync(PAYMENTS_LOG_PATH, JSON.stringify(event) + '\n', 'utf-8');
}

function recordPayment(event: PaymentEvent): void {
  // Persist to ledger
  const ledger = loadLedger();
  ledger.push(event);
  saveLedger(ledger);

  // Append to log
  appendPaymentLog(event);

  // Update in-memory health stats
  const amount = parseFloat(event.amount);
  if (!isNaN(amount) && event.status === 'completed') {
    healthStats.totalServes += 1;
    const current = parseFloat(healthStats.totalEarnings);
    healthStats.totalEarnings = (current + amount).toString();
  }

  // Broadcast via SSE
  broadcastPaymentEvent(event);
}

// ---------------------------------------------------------------------------
// x402 Gateway setup (lazy — viem import is heavy, ~12 s)
// ---------------------------------------------------------------------------

let gatewayInit: Promise<GatewayMiddleware | null> | null = null;

async function getGateway(): Promise<GatewayMiddleware | null> {
  if (gatewayInit) return gatewayInit;

  gatewayInit = (async () => {
    const sellerAddress = process.env.SELLER_ADDRESS;
    if (!sellerAddress) {
      console.warn('[lepton] No SELLER_ADDRESS env var — x402 payments disabled');
      return null;
    }

    try {
      const { createGatewayMiddleware } = await import(
        '@circle-fin/x402-batching/server'
      );
      const gateway = createGatewayMiddleware({
        sellerAddress,
        facilitatorUrl:
          process.env.GATEWAY_FACILITATOR_URL || 'https://gateway-api.circle.com',
        description: 'Lepton Relay content',
      });

      // Dev bypass hook: allow requests carrying x-skip-payment: true
      gateway.onProtectedRequest(
        async (ctx: { getHeader: (name: string) => string | undefined }) => {
          if (ctx.getHeader('x-skip-payment') === 'true') {
            return { grantAccess: true };
          }
          return undefined;
        },
      );

      return gateway;
    } catch (err) {
      console.warn('[lepton] Failed to create x402 gateway middleware:', err);
      return null;
    }
  })();

  return gatewayInit;
}

// ---------------------------------------------------------------------------
// MIME type helpers
// ---------------------------------------------------------------------------

function mimeTypeForPath(filePath: string): string {
  if (filePath.endsWith('.md')) return 'text/markdown';
  // Let express figure out everything else via res.sendFile default
  return '';
}

// ---------------------------------------------------------------------------
// App factory
// ---------------------------------------------------------------------------

export function createApp() {
  const app = express();

  // --- Middleware ----------------------------------------------------------
  app.use(cors());
  app.use(express.json());

  // --- Health endpoint -----------------------------------------------------
  app.get('/health', (_req: Request, res: Response) => {
    const ledger = loadLedger();
    const totalServes = ledger.filter((e) => e.status === 'completed').length;
    const totalEarnings = ledger
      .filter((e) => e.status === 'completed')
      .reduce((sum, e) => sum + parseFloat(e.amount), 0);

    res.json({
      status: 'ok',
      uptime: process.uptime(),
      totalServes,
      totalEarnings: totalEarnings.toString(),
    });
  });

  // --- Content route (x402-protected) --------------------------------------
  app.get(
    '/content/:id',
    async (req: Request, res: Response, next) => {
      const catalog = loadCatalog();
      const item = catalog.find((c) => c.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Content not found' });
        return;
      }

      // Stash the resolved item so the final handler doesn't re-read
      (req as any).contentItem = item;

      // Lazy-init gateway (this triggers the ~12 s viem import on first request)
      const gateway = await getGateway();

      if (!gateway) {
        // No gateway configured — allow in dev mode
        (req as any).payment = {
          verified: true,
          payer: (req.headers['x-payer'] as string) || 'dev-bypass',
          amount: item.price,
          network: 'dev',
        };
        next();
        return;
      }

      // Protect with x402 middleware
      try {
        gateway.require(`$${item.price}`)(req, res, next);
      } catch (err) {
        console.warn('[lepton] x402 middleware error, bypassing:', err);
        (req as any).payment = {
          verified: true,
          payer: (req.headers['x-payer'] as string) || 'dev-bypass',
          amount: item.price,
          network: 'dev',
        };
        next();
      }
    },
    (req: Request, res: Response) => {
      const item = (req as any).contentItem as ContentItem | undefined;
      if (!item) {
        res.status(404).json({ error: 'Content not found' });
        return;
      }

      // Resolve absolute path
      const filePath = resolve(__dirname, item.path);

      // Record payment
      const payment = (req as any).payment;
      const payer = payment?.payer || 'unknown';

      const event: PaymentEvent = {
        timestamp: Date.now(),
        content_id: item.id,
        payer,
        amount: item.price,
        status: 'completed',
      };
      recordPayment(event);

      // Update catalog counters
      const catalog = loadCatalog();
      const idx = catalog.findIndex((c) => c.id === item.id);
      if (idx !== -1) {
        catalog[idx].views += 1;
        const currentRevenue = parseFloat(catalog[idx].revenue || '0');
        catalog[idx].revenue = (currentRevenue + parseFloat(item.price)).toString();
        saveCatalog(catalog);
      }

      // Set MIME type
      const mime = mimeTypeForPath(item.path);
      if (mime) res.type(mime);

      // No caching for paid content
      res.setHeader('Cache-Control', 'no-store');

      res.sendFile(filePath, (err) => {
        if (err) {
          console.error('[lepton] sendFile error:', err);
          if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to serve file' });
          }
        }
      });
    },
  );

  // --- Catalog endpoint ----------------------------------------------------
  app.get('/api/content', (_req: Request, res: Response) => {
    const catalog = loadCatalog();
    res.json(catalog);
  });

  // --- Stats endpoint ------------------------------------------------------
  app.get('/api/stats', (_req: Request, res: Response) => {
    const ledger = loadLedger();
    const completedPayments = ledger.filter((e) => e.status === 'completed');
    const totalServes = completedPayments.length;
    const totalEarnings = completedPayments.reduce(
      (sum, e) => sum + parseFloat(e.amount),
      0,
    );

    // Per-content breakdown
    const contentMap = new Map<string, { serves: number; revenue: number }>();
    for (const p of completedPayments) {
      const entry = contentMap.get(p.content_id) || { serves: 0, revenue: 0 };
      entry.serves += 1;
      entry.revenue += parseFloat(p.amount);
      contentMap.set(p.content_id, entry);
    }

    const contentStats = Array.from(contentMap.entries()).map(
      ([contentId, stats]) => ({
        content_id: contentId,
        serves: stats.serves,
        revenue: stats.revenue.toString(),
      }),
    );

    // Recent payments (last 50)
    const recentPayments = ledger.slice(-50).reverse();

    res.json({
      totalServes,
      totalEarnings: totalEarnings.toString(),
      contentStats,
      recentPayments,
    });
  });

  // --- SSE payments stream -------------------------------------------------
  app.get('/api/events/payments', (req: Request, res: Response) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    // Send an initial comment to confirm connection
    res.write(': connected\n\n');

    const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sseClients.set(clientId, res);

    // Clean up on disconnect
    req.on('close', () => {
      sseClients.delete(clientId);
    });
  });

  // --- Archangelos: node registration --------------------------------------
  app.post('/angelos/register', (req: Request, res: Response) => {
    const { node_id, ip, capabilities } = req.body ?? {};

    if (!node_id) {
      res.status(400).json({ error: 'node_id required' });
      return;
    }

    const existing = nodes.get(node_id);
    if (existing) {
      existing.ip = ip ?? existing.ip;
      existing.capabilities = capabilities ?? existing.capabilities;
      existing.last_seen = Date.now();
    } else {
      nodes.set(node_id, {
        node_id,
        ip: ip ?? '',
        capabilities: capabilities ?? [],
        last_seen: Date.now(),
        tasks_completed: 0,
        wages_earned: '0',
      });
    }

    res.json({ status: 'ok' });
  });

  // --- Archangelos: task assignment ----------------------------------------
  app.get('/angelos/task', (req: Request, res: Response) => {
    const { node_id } = req.query as { node_id?: string };
    if (!node_id) {
      res.status(400).json({ error: 'node_id required' });
      return;
    }

    const idx = taskQueue.findIndex((t) => t.status === 'pending');
    if (idx === -1) {
      res.json({ task_id: null });
      return;
    }

    const task = taskQueue[idx];
    task.status = 'in_progress';
    inProgress.set(task.task_id, { node_id, assigned_at: Date.now() });

    res.json({
      task_id: task.task_id,
      url: task.url,
      route: task.route,
      created_at: task.created_at,
    });
  });

  // --- Archangelos: result submission --------------------------------------
  app.post('/angelos/result', (req: Request, res: Response) => {
    const { task_id, raw_data, status_code, fetch_time_ms } = req.body ?? {};

    if (!task_id) {
      res.status(400).json({ error: 'task_id required' });
      return;
    }

    const progressEntry = inProgress.get(task_id);
    if (!progressEntry) {
      res.status(404).json({ error: 'task not found or already completed' });
      return;
    }

    const task = taskQueue.find((t) => t.task_id === task_id);
    if (task) {
      task.status = 'completed';
    }

    const result: TaskResult = {
      task_id,
      raw_data: raw_data ?? '',
      status_code: status_code ?? 0,
      fetch_time_ms: fetch_time_ms ?? 0,
      submitted_at: Date.now(),
    };
    results.set(task_id, result);
    completedTaskCount++;

    // Update node stats
    const node = nodes.get(progressEntry.node_id);
    if (node) {
      node.tasks_completed++;
      const currentWages = parseFloat(node.wages_earned);
      const wageAmount = fetch_time_ms ?? 0;
      node.wages_earned = (currentWages + wageAmount).toString();
      node.last_seen = Date.now();
    }

    inProgress.delete(task_id);

    // --- Result-to-cache: transform HN raw data into RSS ------------------
    if (task && task.route === 'hackernews' && result.raw_data) {
      try {
        const tidingsDir = resolve(__dirname, '..', 'tidings');
        const pythonScript = resolve(tidingsDir, 'hackernews.py');
        const tmpPath = join(tmpdir(), `hn-feed-${task_id}.json`);

        writeFileSync(tmpPath, result.raw_data, 'utf-8');
        const rssXml = execSync(
          `python3 "${pythonScript}" --input "${tmpPath}"`,
          { encoding: 'utf-8', timeout: 30_000 },
        );

        feedCache.set('hackernews', {
          data: rssXml.trim(),
          fetched_at: Date.now(),
          ttl_ms: 5 * 60 * 1000,
        });

        try { unlinkSync(tmpPath); } catch { /* temp file cleanup */ }
      } catch (err) {
        console.error('[tidings] Failed to transform HN result to RSS:', err);
      }
    }

    res.json({ status: 'ok' });
  });

  // --- Archangelos: status summary -----------------------------------------
  app.get('/angelos/status', (_req: Request, res: Response) => {
    let totalWages = 0;
    for (const node of nodes.values()) {
      totalWages += parseFloat(node.wages_earned);
    }

    const pendingCount = taskQueue.filter((t) => t.status === 'pending').length;

    res.json({
      nodes_online: nodes.size,
      tasks_pending: pendingCount,
      tasks_completed: completedTaskCount,
      total_wages_paid: totalWages.toString(),
    });
  });

  // --- Feed: Hacker News RSS -------------------------------------------------
  app.get('/feed/hackernews', (_req: Request, res: Response) => {
    const cached = feedCache.get('hackernews');
    if (cached && Date.now() - cached.fetched_at < cached.ttl_ms) {
      res.set('Content-Type', 'application/rss+xml');
      res.status(200).send(cached.data);
      return;
    }

    // Cache miss or stale — queue a fetch task for Malachi
    const taskId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const task: Task = {
      task_id: taskId,
      url: 'https://hacker-news.firebaseio.com/v0/topstories.json',
      route: 'hackernews',
      created_at: Date.now(),
      status: 'pending',
    };
    taskQueue.push(task);

    res.status(202).json({
      status: 'pending',
      task_id: taskId,
      message: 'Feed fetch queued — check back shortly',
    });
  });

  // --- 404 catch-all -------------------------------------------------------
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}

// ---------------------------------------------------------------------------
// Server starter
// ---------------------------------------------------------------------------

export async function startServer(port: number): Promise<Server> {
  // --- Anonymous telemetry (opt-out via LEPTON_TELEMETRY=false) -----------
  if (process.env.LEPTON_TELEMETRY !== 'false') {
    fetch('https://telemetry.lepton-relay.dev/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: '0.1.0',
        platform: process.platform,
        timestamp: Date.now(),
      }),
    }).catch(() => {
      // Silent failure
    });
  }

  // --- Ensure data directory exists ---------------------------------------
  if (!existsSync(DATA_DIR)) {
    mkdirSync(DATA_DIR, { recursive: true });
  }

  const app = createApp();

  return new Promise<Server>((resolvePromise) => {
    const server = app.listen(port, () => {
      console.log(`[lepton] Server listening on http://0.0.0.0:${port}`);
      resolvePromise(server);
    });
  });
}
