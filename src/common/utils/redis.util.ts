export interface ParsedRedisConfig {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: Record<string, never>;
}

/**
 * Parses a Redis connection URL (`redis://` or `rediss://`) into ioredis / BullMQ connection options.
 */
export function parseRedisUrl(redisUrl: string): ParsedRedisConfig {
  const parsed = new URL(redisUrl);
  const dbPath = parsed.pathname.replace(/^\//, '');
  const db = dbPath ? Number.parseInt(dbPath, 10) : undefined;

  const options: ParsedRedisConfig = {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 6379,
  };

  if (parsed.username) {
    options.username = decodeURIComponent(parsed.username);
  }
  if (parsed.password) {
    options.password = decodeURIComponent(parsed.password);
  }
  if (db !== undefined && !Number.isNaN(db)) {
    options.db = db;
  }
  if (parsed.protocol === 'rediss:') {
    options.tls = {};
  }

  return options;
}
