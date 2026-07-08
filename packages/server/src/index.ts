import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { CLIENT_DIST, PORT, UPLOAD_DIR } from './config.js';
import { authRouter } from './auth.js';
import { apiRouter } from './api.js';
import { TrpgRoom } from './rooms/TrpgRoom.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

app.use(authRouter);
app.use(apiRouter);
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

// 프로덕션: 빌드된 클라이언트 서빙 (SPA fallback)
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/matchmake') || req.path.startsWith('/uploads'))
      return next();
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

const httpServer = http.createServer(app);

const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

// 룸 코드로 세션 인스턴스를 구분한다 (세션 = 룸, 기획서 §1.2)
gameServer.define('trpg', TrpgRoom).filterBy(['code']);

gameServer.listen(PORT).then(() => {
  console.log(`[trpg] server listening on http://localhost:${PORT}`);
});
