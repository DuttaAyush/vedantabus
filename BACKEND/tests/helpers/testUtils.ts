import 'dotenv/config';
import { prisma } from '../../src/prisma';
import { generateAccessToken, generateRefreshToken } from '../../src/middleware/auth';

export const TEST_RUN_TAG = `vt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export function uniqueId(prefix = 'test'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function uniquePhone(): string {
  const digits = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`.slice(-10);
  return `+91${digits}`;
}

export function generateTestToken(
  id: string,
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN' = 'USER'
): string {
  return generateAccessToken(id, role);
}

export function generateTestRefreshToken(
  id: string,
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN' = 'USER'
): string {
  return generateRefreshToken(id, role);
}

export function getAuthHeader(
  id: string,
  role: 'USER' | 'ADMIN' | 'SUPER_ADMIN' = 'USER'
): { Authorization: string } {
  return { Authorization: `Bearer ${generateTestToken(id, role)}` };
}

export async function disconnectPrisma(): Promise<void> {
  try {
    await prisma.$disconnect();
  } catch {
    // ignore disconnect errors during teardown
  }
}
