import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// CJS 실행 모드(tsx): __dirname 사용 가능
const pkgRoot = path.resolve(__dirname, '..');

export const PORT = Number(process.env.PORT ?? 2567);
export const DATA_DIR = process.env.DATA_DIR ?? path.join(pkgRoot, 'data');
export const UPLOAD_DIR = process.env.UPLOAD_DIR ?? path.join(pkgRoot, 'uploads');
export const CLIENT_DIST = path.resolve(pkgRoot, '..', 'client', 'dist');

for (const dir of [DATA_DIR, path.join(DATA_DIR, 'state'), path.join(DATA_DIR, 'snapshots'), UPLOAD_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const secretFile = path.join(DATA_DIR, 'jwt-secret.txt');

export function getJwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (fs.existsSync(secretFile)) return fs.readFileSync(secretFile, 'utf8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, secret, 'utf8');
  return secret;
}
