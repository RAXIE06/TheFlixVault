import express from 'express';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { initDatabase, getDBStatus, memoryStore } from './server/db';
import { publicRouter } from './server/routes/public';
import { adminRouter } from './server/routes/admin';
import { OrderModel } from './server/models/Order';
import { deliverOrderPackToTelegramDm } from './server/paymentVerifier';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOT_HANDLE = (process.env.TELEGRAM_BOT_USERNAME || 'FlixVaultBot').replace(/^@/, '');
const SUPPORT_BOT_HANDLE = (
  process.env.TELEGRAM_SUPPORT_BOT_USERNAME || 'Premium_MembershipXBot'
).replace(/^@/, '');

async function callTelegramBot(method: string, payload: Record<string, any>) {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) throw new Error('TELEGRAM_BOT_TOKEN not configured');

  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.description || `Telegram ${method} failed`);
  }
  return data.result;
}

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  // Connect to MongoDB Atlas (with graceful memory fallback)
  await initDatabase();

  // Core Middleware
  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());

  // Telegram Bot Webhook for /start claim_<ORDER_ID> DM pack delivery
  app.post('/api/telegram/webhook', async (req, res) => {
    try {
      const msg = req.body?.message;
      if (!msg?.text || !msg?.chat?.id) {
        res.json({ ok: true });
        return;
      }

      const chatId = String(msg.chat.id);
      const text = String(msg.text).trim();

      if (text.startsWith('/start')) {
        const payload = text.replace(/^\/start\s*/i, '').trim();
        if (payload.startsWith('claim_')) {
          const dbStatus = getDBStatus();
          const order: any = dbStatus.connected
            ? await OrderModel.findOne({
                $or: [{ claimToken: payload }, { claimToken: new RegExp(`^${payload}`) }],
              }).lean()
            : memoryStore.orders.find(
                (o: any) => o.claimToken === payload || String(o.claimToken || '').startsWith(payload)
              );

          if (!order || order.status !== 'verified') {
            await callTelegramBot('sendMessage', {
              chat_id: chatId,
              text: `Claim token invalid or order is not verified yet. Open My Orders in FlixVault or contact @${SUPPORT_BOT_HANDLE}.`,
            });
            res.json({ ok: true });
            return;
          }

          if (dbStatus.connected) {
            await OrderModel.updateOne(
              { orderId: order.orderId },
              { $set: { telegramUserId: chatId } }
            );
          } else {
            order.telegramUserId = chatId;
          }

          await deliverOrderPackToTelegramDm({ ...order, telegramUserId: chatId });
          res.json({ ok: true });
          return;
        }

        await callTelegramBot('sendMessage', {
          chat_id: chatId,
          text:
            `🎬 *FlixVault Mini App (@${BOT_HANDLE})*\n` +
            `Buy ₹19 all-in-one movie packs (480p • 720p • 1080p + all languages) with instant DM delivery.\n` +
            `Need help? Contact @${SUPPORT_BOT_HANDLE}.`,
          parse_mode: 'Markdown',
        });
      }

      res.json({ ok: true });
    } catch (err: any) {
      console.error('[TG WEBHOOK]', err?.message || err);
      res.json({ ok: true });
    }
  });

  // Helper to ensure webhook registration if requested via env
  const webhookUrl = (process.env.TELEGRAM_WEBHOOK_URL || '').trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (webhookUrl && process.env.TELEGRAM_BOT_TOKEN) {
    callTelegramBot('setWebhook', {
      url: webhookUrl,
      ...(webhookSecret ? { secret_token: webhookSecret || crypto.randomBytes(8).toString('hex') } : {}),
    }).catch((e) => console.warn('[TG WEBHOOK SET]', e.message));
  }

  // API Routes (Mount admin router before public router)
  app.use('/api/admin', adminRouter);
  app.use('/api', publicRouter);

  // Explicit 404 JSON handler for all /api/* requests: Never fall through to Vite SPA HTML
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      code: 'NOT_FOUND',
    });
  });

  // Error Handling Middleware (Always return JSON)
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({
      error: 'Internal server error occurred.',
      message: process.env.NODE_ENV === 'development' ? err.message : undefined,
    });
  });

  // Vite Middleware in Development / Static Serving in Production
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `🚀 [FlixVault] Full-stack server listening on http://0.0.0.0:${PORT} (Mini App/DM: @${BOT_HANDLE}, Support: @${SUPPORT_BOT_HANDLE})`
    );
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error in FlixVault server:', err);
  process.exit(1);
});
