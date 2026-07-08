import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { UPLOAD_DIR } from './config.js';
import { authOf, requireAuth } from './auth.js';
import { roomStore } from './store.js';

export const apiRouter = Router();

/* ── 룸 메타 (기획서 §5.1) ── */

apiRouter.post('/api/rooms', requireAuth, (req, res) => {
  const { name, viewMode } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'invalid_name' });
  // 뷰 형식은 룸 생성 시 GM이 결정, 이후 변경 불가
  const mode = viewMode === 'view45' ? 'view45' : 'top2d';
  const auth = authOf(req);
  const room = roomStore.create(name.trim(), auth.sub, mode);
  res.json({ id: room.id, code: room.code, name: room.name, gmMemberId: room.gmMemberId, viewMode: mode });
});

apiRouter.get('/api/rooms/mine', requireAuth, (req, res) => {
  const auth = authOf(req);
  res.json(
    roomStore.listByGm(auth.sub).map((r) => ({ id: r.id, code: r.code, name: r.name, createdAt: r.createdAt })),
  );
});

apiRouter.get('/api/rooms/code/:code', requireAuth, (req, res) => {
  const room = roomStore.findByCode(req.params.code);
  if (!room) return res.status(404).json({ error: 'room_not_found' });
  res.json({ id: room.id, code: room.code, name: room.name });
});

/* ── 에셋 업로드 (S3 대체 로컬 저장, 교체 지점) ── */

const IMAGE_MIME = /^image\/(png|jpe?g|gif|webp)$/;
// GLB/glTF 3D 모델 (45도 뷰): 브라우저가 mime을 octet-stream으로 보내는 경우가 많아 확장자로 판별
const MODEL_MIME = /^model\/(gltf-binary|gltf\+json)$/;
const MODEL_EXT = /\.(glb|gltf)$/i;
const MAX_SIZE = 25 * 1024 * 1024;

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10) || '.bin';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_SIZE },
  fileFilter: (_req, file, cb) => {
    const ok =
      IMAGE_MIME.test(file.mimetype) || MODEL_MIME.test(file.mimetype) || MODEL_EXT.test(file.originalname);
    cb(null, ok);
  },
});

apiRouter.post('/api/assets', requireAuth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'invalid_file' });
  res.json({ url: `/uploads/${req.file.filename}`, mime: req.file.mimetype, size: req.file.size });
});
