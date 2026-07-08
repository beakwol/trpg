import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from './config.js';
import { newId, userStore } from './store.js';

const JWT_SECRET = getJwtSecret();
const TOKEN_TTL = '7d';

export interface TokenPayload {
  /** memberId: 계정 userId 또는 게스트 id */
  sub: string;
  name: string;
  kind: 'user' | 'guest';
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

export function verifyToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, JWT_SECRET);
  if (typeof decoded === 'string' || !decoded.sub) throw new Error('invalid_token');
  return decoded as unknown as TokenPayload;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

/** Express 인증 미들웨어: Authorization: Bearer <jwt> */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try {
    (req as Request & { auth: TokenPayload }).auth = verifyToken(token);
    next();
  } catch {
    return res.status(401).json({ error: 'unauthorized' });
  }
}

export function authOf(req: Request): TokenPayload {
  return (req as Request & { auth: TokenPayload }).auth;
}

export const authRouter = Router();

authRouter.post('/api/auth/register', (req, res) => {
  const { email, password, displayName } = req.body ?? {};
  if (typeof email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return res.status(400).json({ error: 'invalid_email' });
  if (typeof password !== 'string' || password.length < 8)
    return res.status(400).json({ error: 'weak_password' });
  if (typeof displayName !== 'string' || !displayName.trim())
    return res.status(400).json({ error: 'invalid_name' });
  if (userStore.findByEmail(email)) return res.status(409).json({ error: 'email_taken' });

  const user = userStore.create(email, displayName.trim(), hashPassword(password));
  const token = signToken({ sub: user.id, name: user.displayName, kind: 'user' });
  res.json({ token, user: { id: user.id, email: user.email, displayName: user.displayName } });
});

authRouter.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  const user = typeof email === 'string' ? userStore.findByEmail(email) : undefined;
  if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash))
    return res.status(401).json({ error: 'invalid_credentials' });
  const token = signToken({ sub: user.id, name: user.displayName, kind: 'user' });
  res.json({ token, user: { id: user.id, email: user.email, displayName: user.displayName } });
});

/** 게스트 입장 (기획서 §5.1): 계정 없이 닉네임만으로 토큰 발급 */
authRouter.post('/api/auth/guest', (req, res) => {
  const { nickname } = req.body ?? {};
  if (typeof nickname !== 'string' || !nickname.trim())
    return res.status(400).json({ error: 'invalid_nickname' });
  const guestId = newId('g');
  const token = signToken({ sub: guestId, name: nickname.trim(), kind: 'guest' });
  res.json({ token, guestId, nickname: nickname.trim() });
});
