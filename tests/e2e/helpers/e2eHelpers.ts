import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const dotenv = require(path.resolve(__dirname, '../../../BACKEND/node_modules/dotenv'));
dotenv.config({ path: path.resolve(__dirname, '../../../BACKEND/.env') });

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../../BACKEND/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const jwt = require(path.resolve(__dirname, '../../../BACKEND/node_modules/jsonwebtoken'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const bcrypt = require(path.resolve(__dirname, '../../../BACKEND/node_modules/bcryptjs'));

export const BACKEND_URL = 'http://localhost:5000';
export const FRONTEND_URL = 'http://localhost:3000';
export const ADMIN_URL = 'http://localhost:3001';

const ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ||
  'yatrabus_jwt_access_secret_fallback_key_2026_super_secure_random_production_default';

export const prisma = new PrismaClient();

export function uniqueTag(prefix = 'e2e'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function uniquePhone(): string {
  const digits = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`.slice(-10);
  return `+91${digits}`;
}

export function signJwt(id: string, role: 'USER' | 'ADMIN' | 'SUPER_ADMIN'): string {
  return jwt.sign({ id, role }, ACCESS_SECRET, { expiresIn: '2h' });
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}
