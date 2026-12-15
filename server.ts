import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { KeepAliveEngine } from './server/keepAlive.ts';
import { WhatsAppBotManager } from './server/whatsappManager.ts';
import { askGemini } from './server/geminiService.ts';
import {
  GAMES_CATALOG,
  GAME_CATEGORIES,
  generateAutoGame,
  normalizeGameLevel,
  parseGameLevelInput,
  type GameDefinition,
  type GameEngineType,
  type GameLevel,
} from './shared/gamesCatalog.ts';
import {
  listWebMultiplayerRooms,
  createWebMultiplayerRoom,
  joinWebMultiplayerRoom,
  launchWebMultiplayerRoom,
  actWebMultiplayerRoom,
} from './server/gamesEngine.ts';
import {
  loginUser,
  registerUser,
  verifyBearerToken,
  revokeBearerToken,
  listCustomCommands,
} from './server/userStore.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '6mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const broadcast = (event: string, payload: unknown) => {
    const serialized = JSON.stringify({ event, payload });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const keepAlive = new KeepAliveEngine(PORT, (status) => {
    broadcast('keepalive:update', status);
  });

  const botManager = new WhatsAppBotManager(
    (state) => {
      broadcast('whatsapp:update', state);
    },
    (room) => {
      broadcast('multiplayer:update', room);
    }
  );

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        event: 'init',
        payload: {
          whatsapp: botManager.getPublicState(),
          keepAlive: keepAlive.getStatus(),
          multiplayerRooms: listWebMultiplayerRooms(),
        },
      })
    );
  });

  // Render & External Keep-Alive Health Endpoints
  app.get('/health', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ua = String(req.headers['user-agent'] || '');
    if (!ua.includes('WASBOT-KeepAlive')) {
      keepAlive.recordExternalPing();
    }
    const mem = process.memoryUsage();
    res.json({
      status: 'ok',
      service: 'WASBOT.io',
      uptimeSec: Math.round(process.uptime()),
      memoryMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      whatsappState: botManager.getPublicState().connectionState,
      keepAliveEnabled: keepAlive.getStatus().enabled,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, pong: Date.now() });
  });

  // Unified Status Endpoint
  app.get('/api/status', (_req, res) => {
    const mem = process.memoryUsage();
    res.json({
      whatsapp: botManager.getPublicState(),
      keepAlive: keepAlive.getStatus(),
      system: {
        uptimeSec: Math.round(process.uptime()),
        rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
        heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
        nodeVersion: process.version,
        gamesCount: GAMES_CATALOG.length,
      },
    });
  });

  const requireAuth = (req: express.Request, res: express.Response) => {
    const user = verifyBearerToken(req.headers.authorization);
    if (!user) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required. Please log in with your username.',
      });
      return null;
    }
    return user;
  };

  // Username Auth Routes (Login & Create User)
  app.post('/api/auth/register', (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const result = registerUser(username);
      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create user';
      const status = message.includes('already exists') ? 409 : 400;
      res.status(status).json({ ok: false, error: message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const result = loginUser(username);
      res.json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to login';
      if (message === 'USER_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          code: 'USER_NOT_FOUND',
          error: 'No user found with that username. Tap Create User to register.',
        });
        return;
      }
      res.status(400).json({ ok: false, error: message });
    }
  });

  app.get('/api/auth/me', (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    res.json({ ok: true, user });
  });

  app.post('/api/auth/logout', (req, res) => {
    revokeBearerToken(req.headers.authorization);
    res.json({ ok: true });
  });

  // Custom Bot Commands Routes
  app.get('/api/commands/custom', (_req, res) => {
    res.json({ ok: true, commands: listCustomCommands() });
  });

  app.post('/api/commands/custom', (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    try {
      const trigger = typeof req.body?.trigger === 'string' ? req.body.trigger : '';
      const response = typeof req.body?.response === 'string' ? req.body.response : '';
      const mode = req.body?.mode === 'ai' ? 'ai' : 'static';
      const description = typeof req.body?.description === 'string' ? req.body.description : '';
      const commands = botManager.addCustomCommand({
        trigger,
        response,
        mode,
        description,
        createdBy: user.displayName,
      });
      res.json({ ok: true, commands, state: botManager.getPublicState() });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save custom command',
      });
    }
  });

  app.delete('/api/commands/custom/:trigger', (req, res) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const trigger = String(req.params.trigger || '');
    const result = botManager.deleteCustomCommand(trigger);
    if (!result.removed) {
      res.status(404).json({ ok: false, error: 'Custom command not found.' });
      return;
    }
    res.json({ ok: true, commands: result.commands, state: botManager.getPublicState() });
  });

  // WhatsApp Connection Routes
  app.post('/api/whatsapp/connect-qr', async (_req, res) => {
    try {
      const state = await botManager.connectWithQR();
      res.json({ ok: true, state });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'QR start failed' });
    }
  });

  app.post('/api/whatsapp/connect-phone', async (req, res) => {
    try {
      const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber : '';
      const state = await botManager.connectWithPhone(phoneNumber);
      res.json({ ok: true, state });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Pairing failed' });
    }
  });

  app.post('/api/whatsapp/disconnect', async (_req, res) => {
    const state = await botManager.disconnect(true);
    res.json({ ok: true, state });
  });

  app.get('/api/whatsapp/session', (_req, res) => {
    try {
      const sessionId = botManager.exportSessionId();
      res.json({ ok: true, sessionId });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'No session available' });
    }
  });

  app.post('/api/whatsapp/session/restore', async (req, res) => {
    try {
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
      const state = await botManager.restoreSessionId(sessionId);
      res.json({ ok: true, state });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Restore failed' });
    }
  });

  // Plugins & Bot Config Routes
  app.post('/api/plugins/:id/toggle', (req, res) => {
    const id = String(req.params.id || '');
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
    const plugins = botManager.togglePlugin(id, enabled);
    res.json({ ok: true, plugins });
  });

  app.post('/api/bot/settings', (req, res) => {
    const state = botManager.updateSettings({
      prefix: typeof req.body?.prefix === 'string' ? req.body.prefix : undefined,
      botMode: req.body?.botMode === 'public' || req.body?.botMode === 'private' ? req.body.botMode : undefined,
      geminiAutoReply: typeof req.body?.geminiAutoReply === 'boolean' ? req.body.geminiAutoReply : undefined,
      geminiSystemPrompt: typeof req.body?.geminiSystemPrompt === 'string' ? req.body.geminiSystemPrompt : undefined,
      afkReason: req.body?.afkReason === null || typeof req.body?.afkReason === 'string' ? req.body.afkReason : undefined,
    });
    res.json({ ok: true, state });
  });

  app.post('/api/bot/command', async (req, res) => {
    try {
      const command = typeof req.body?.command === 'string' ? req.body.command : '';
      const result = await botManager.executeConsoleCommand(command);
      res.json({ ok: true, reply: result.reply, state: botManager.getPublicState() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Command error' });
    }
  });

  // Gemini AI Bot Routes
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      const systemInstruction =
        typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : undefined;
      const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : undefined;
      const imageMimeType = typeof req.body?.imageMimeType === 'string' ? req.body.imageMimeType : undefined;
      const history = Array.isArray(req.body?.history)
        ? req.body.history.filter(
            (m: unknown): m is { role: 'user' | 'model'; text: string } =>
              Boolean(m) &&
              typeof m === 'object' &&
              ((m as { role?: string }).role === 'user' || (m as { role?: string }).role === 'model') &&
              typeof (m as { text?: string }).text === 'string'
          )
        : undefined;

      const result = await askGemini(prompt, {
        systemInstruction,
        imageBase64,
        imageMimeType,
        history,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gemini request failed';
      res.status(500).json({ ok: false, error: message });
    }
  });

  // Render Keep-Alive Engine Routes
  app.post('/api/keepalive/config', (req, res) => {
    try {
      const status = keepAlive.configure({
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        intervalMinutes: typeof req.body?.intervalMinutes === 'number' ? req.body.intervalMinutes : undefined,
        customTargetUrl: typeof req.body?.customTargetUrl === 'string' ? req.body.customTargetUrl : undefined,
      });
      res.json({ ok: true, status });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid keep-alive config' });
    }
  });

  app.post('/api/keepalive/ping', async (_req, res) => {
    const record = await keepAlive.pingNow('manual');
    res.json({ ok: true, record, status: keepAlive.getStatus() });
  });

  // Games Catalog, Random & Auto-Generated Game Endpoints
  app.get('/api/games', (_req, res) => {
    res.json({
      total: GAMES_CATALOG.length,
      categories: GAME_CATEGORIES,
      games: GAMES_CATALOG,
    });
  });

  app.get('/api/games/random', (req, res) => {
    const levelQuery = typeof req.query?.level === 'string' ? parseGameLevelInput(req.query.level) : null;
    const pool = levelQuery
      ? GAMES_CATALOG.filter((g) => normalizeGameLevel(g.difficulty) === levelQuery)
      : GAMES_CATALOG;
    const pick = pool[Math.floor(Math.random() * pool.length)] || GAMES_CATALOG[0];
    res.json({ ok: true, game: pick, level: normalizeGameLevel(pick.difficulty) });
  });

  app.post('/api/games/autogen', (req, res) => {
    const levelRaw = typeof req.body?.level === 'string' ? req.body.level : undefined;
    const engineRaw = typeof req.body?.engine === 'string' ? (req.body.engine as GameEngineType) : undefined;
    const parsedLevel: GameLevel | undefined = levelRaw ? parseGameLevelInput(levelRaw) || undefined : undefined;
    const game = generateAutoGame({ level: parsedLevel, engine: engineRaw });
    res.json({ ok: true, game });
  });

  // Unlimited Multiplayer Rooms (40s .enter countdown + Multi-User Setup)
  app.get('/api/multiplayer/rooms', (_req, res) => {
    res.json({ ok: true, rooms: listWebMultiplayerRooms() });
  });

  app.post('/api/multiplayer/create', (req, res) => {
    try {
      const gameSlug = typeof req.body?.gameSlug === 'string' ? req.body.gameSlug : 'ttt-classic';
      const hostName = typeof req.body?.hostName === 'string' ? req.body.hostName : 'Host';
      const mode = req.body?.mode === 'solo' ? 'solo' : 'multiplayer';
      const difficulty =
        typeof req.body?.difficulty === 'string'
          ? parseGameLevelInput(req.body.difficulty) || undefined
          : undefined;
      const skipSetup = typeof req.body?.skipSetup === 'boolean' ? req.body.skipSetup : true;
      const playerNames = Array.isArray(req.body?.playerNames)
        ? req.body.playerNames.filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0)
        : undefined;
      const customGame =
        req.body?.customGame && typeof req.body.customGame === 'object' && typeof req.body.customGame.slug === 'string'
          ? (req.body.customGame as GameDefinition)
          : undefined;

      const room = createWebMultiplayerRoom(gameSlug, hostName, mode, {
        difficulty,
        skipSetup,
        playerNames,
        customGame,
      });
      res.json({ ok: true, room });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to create room' });
    }
  });

  app.post('/api/multiplayer/enter', (req, res) => {
    try {
      const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : '';
      const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : `web-${Date.now()}`;
      const playerName = typeof req.body?.playerName === 'string' ? req.body.playerName : 'Player';
      const room = joinWebMultiplayerRoom(roomId, playerId, playerName);
      res.json({ ok: true, room });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to enter room' });
    }
  });

  app.post('/api/multiplayer/go', (req, res) => {
    try {
      const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : '';
      const room = launchWebMultiplayerRoom(roomId);
      res.json({ ok: true, room });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to launch room' });
    }
  });

  app.post('/api/multiplayer/move', (req, res) => {
    try {
      const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : '';
      const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : 'player';
      const playerName = typeof req.body?.playerName === 'string' ? req.body.playerName : 'Player';
      const move = typeof req.body?.move === 'string' ? req.body.move : '';
      const result = actWebMultiplayerRoom(roomId, playerId, playerName, move);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Move failed' });
    }
  });

  // Frontend Vite / Static Serving
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    keepAlive.start();
    console.log(`WASBOT.io listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    keepAlive.stop();
    void botManager.disconnect(false).finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
