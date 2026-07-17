import "server-only";

import Redis from "ioredis";

import { logError } from "@/server/services/logger";

import type { SortedSetStore } from "./sliding-window";

/**
 * Redis wiring for the rate limiter (SPEC §3, AGENT.md §5).
 *
 * A single `ioredis` connection is reused across hot reloads in development.
 * `RedisSortedSetStore` adapts the connection to the pure `SortedSetStore`
 * interface the sliding-window algorithm depends on.
 */

const globalForRedis = globalThis as unknown as { b2yRedis?: Redis };

/** Lazily-created shared Redis connection. */
export function getRedis(): Redis {
  if (!globalForRedis.b2yRedis) {
    const url = process.env.REDIS_URL;
    if (!url) {
      throw new Error("REDIS_URL is not set — cannot initialise the limiter.");
    }
    const client = new Redis(url, {
      // Keep auth latency bounded and don't queue forever if Redis is down.
      maxRetriesPerRequest: 2,
      // Reconnect on READONLY (failover) errors.
      reconnectOnError: () => true,
      lazyConnect: false,
    });
    // Never let an unhandled 'error' crash the process; the limiter fails open.
    client.on("error", (err) => {
      logError("rate-limit.redis", err);
    });
    globalForRedis.b2yRedis = client;
  }
  return globalForRedis.b2yRedis;
}

/** Adapt a Redis connection to the sorted-set primitives the window needs. */
export class RedisSortedSetStore implements SortedSetStore {
  constructor(private readonly redis: Redis = getRedis()) {}

  async removeBelow(key: string, cutoff: number): Promise<void> {
    await this.redis.zremrangebyscore(key, 0, cutoff);
  }

  async count(key: string): Promise<number> {
    return this.redis.zcard(key);
  }

  async add(key: string, score: number, member: string): Promise<void> {
    await this.redis.zadd(key, score, member);
  }

  async expire(key: string, ms: number): Promise<void> {
    await this.redis.pexpire(key, ms);
  }

  async clear(key: string): Promise<void> {
    await this.redis.del(key);
  }
}
