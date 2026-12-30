import { PrismaClient } from '@prisma/client';

// Cap per-process connection pool to prevent exhausting remote PostgreSQL max_connections
function buildPooledDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  if (raw.includes('connection_limit=')) return raw;
  const sep = raw.includes('?') ? '&' : '?';
  const limit = process.env.NODE_ENV === 'production' ? 5 : 3;
  return `${raw}${sep}connection_limit=${limit}&pool_timeout=20`;
}

// Prevent multiple instances of Prisma Client in development
const globalForPrisma = global as unknown as { prisma: PrismaClient };
const pooledUrl = buildPooledDatabaseUrl();

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    ...(pooledUrl ? { datasources: { db: { url: pooledUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['query'] : ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
