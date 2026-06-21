import { db, incrementDbWrites } from './db';
import { cacheManager } from './cache';

export class BatchWriter {
  // Buffer structure: query -> count
  private buffer: Map<string, number> = new Map();
  private flushTimer: NodeJS.Timeout | null = null;
  
  // Settings
  private maxBatchSize: number;
  private flushIntervalMs: number;
  private slidingWindowMs: number;

  // Statistics
  public totalSubmitted: number = 0;
  public totalDbWrites: number = 0;
  public lastFlushTime: number = Date.now();

  constructor(maxBatchSize = 50, flushIntervalMs = 5000, slidingWindowMs = 5 * 60 * 1000) {
    this.maxBatchSize = maxBatchSize;
    this.flushIntervalMs = flushIntervalMs;
    this.slidingWindowMs = slidingWindowMs;
    
    this.startTimer();
  }

  private startTimer() {
    this.flushTimer = setInterval(() => {
      this.flush();
    }, this.flushIntervalMs);
  }

  private stopTimer() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /**
   * Configures batch writing parameters dynamically
   */
  public reconfigure(maxSize: number, intervalMs: number, windowMs: number) {
    this.flush(); // Flush whatever we have first
    this.stopTimer();
    
    this.maxBatchSize = maxSize;
    this.flushIntervalMs = intervalMs;
    this.slidingWindowMs = windowMs;
    
    this.startTimer();
    console.log(`BatchWriter reconfigured: MaxSize=${maxSize}, Interval=${intervalMs}ms, Window=${windowMs}ms`);
  }

  /**
   * Adds a search query to the in-memory buffer.
   */
  public addQuery(query: string): void {
    const cleaned = query.trim().toLowerCase();
    if (!cleaned) return;

    this.totalSubmitted++;
    
    // Accumulate the search count
    const currentCount = this.buffer.get(cleaned) || 0;
    this.buffer.set(cleaned, currentCount + 1);

    // If buffer size (number of total accumulated searches) exceeds threshold, flush early
    let totalBufferedCount = 0;
    for (const count of this.buffer.values()) {
      totalBufferedCount += count;
    }

    if (totalBufferedCount >= this.maxBatchSize) {
      console.log(`Buffer size ${totalBufferedCount} reached max limit. Triggering early flush...`);
      this.flush();
    }
  }

  /**
   * Flushes the buffer into SQLite in a single transaction
   */
  public flush(): void {
    if (this.buffer.size === 0) {
      // Just run log maintenance even if no searches were submitted
      this.maintenance();
      return;
    }

    const start = Date.now();
    const items = Array.from(this.buffer.entries());
    this.buffer.clear();

    const insertQueryStmt = db.prepare(`
      INSERT INTO queries (query, count, recent_count)
      VALUES (?, ?, 0)
      ON CONFLICT(query) DO UPDATE SET count = count + ?
    `);

    const insertLogStmt = db.prepare(`
      INSERT INTO search_log (query, timestamp)
      VALUES (?, ?)
    `);

    try {
      // Run in transaction
      const flushTransaction = db.transaction(() => {
        const now = Date.now();
        for (const [query, count] of items) {
          // 1. Update overall historical count
          insertQueryStmt.run(query, count, count);
          
          // 2. Log recent occurrences (one row per occurrence to count properly)
          for (let i = 0; i < count; i++) {
            insertLogStmt.run(query, now);
          }
        }
      });

      flushTransaction();
      incrementDbWrites();
      this.totalDbWrites++;
      this.lastFlushTime = Date.now();
      console.log(`Flushed ${items.length} unique queries in ${Date.now() - start}ms.`);

      // 3. Invalidate prefix cache entries for each query that changed
      for (const [query] of items) {
        cacheManager.invalidateQueryPrefixes(query);
      }

      // 4. Perform recency calculations & log pruning
      this.maintenance();

    } catch (err) {
      console.error('Error during batch flush:', err);
    }
  }

  /**
   * Cleans up old logs and updates query `recent_count` variables in the database.
   */
  private maintenance(): void {
    const start = Date.now();
    const now = Date.now();
    const windowStart = now - this.slidingWindowMs;

    try {
      // Execute maintenance in transaction
      db.transaction(() => {
        // A. Delete old entries beyond the sliding window
        const deleteStmt = db.prepare("DELETE FROM search_log WHERE timestamp < ?");
        const deleteResult = deleteStmt.run(windowStart);
        if (deleteResult.changes > 0) {
          incrementDbWrites();
        }

        // B. Reset recent_count to 0 for queries that no longer have logs
        // Rather than updating all queries (slow), we only reset queries where recent_count > 0 
        // AND which are not in the current window of active search logs.
        const resetRecentStmt = db.prepare(`
          UPDATE queries 
          SET recent_count = 0 
          WHERE recent_count > 0 
            AND query NOT IN (
              SELECT DISTINCT query 
              FROM search_log 
              WHERE timestamp >= ?
            )
        `);
        const resetResult = resetRecentStmt.run(windowStart);
        if (resetResult.changes > 0) {
          incrementDbWrites();
        }

        // C. Update recent_count for currently active query logs
        const updateRecentStmt = db.prepare(`
          UPDATE queries 
          SET recent_count = (
            SELECT COUNT(*) 
            FROM search_log 
            WHERE search_log.query = queries.query 
              AND timestamp >= ?
          )
          WHERE query IN (
            SELECT DISTINCT query 
            FROM search_log 
            WHERE timestamp >= ?
          )
        `);
        const updateResult = updateRecentStmt.run(windowStart, windowStart);
        if (updateResult.changes > 0) {
          incrementDbWrites();
        }
      })();

      // Flush statistics
      // console.log(`Maintenance completed in ${Date.now() - start}ms.`);
    } catch (err) {
      console.error('Error during database maintenance:', err);
    }
  }

  /**
   * Returns stats about the batch writer buffer
   */
  public getStats() {
    let currentSize = 0;
    const items: Record<string, number> = {};
    for (const [query, count] of this.buffer.entries()) {
      currentSize += count;
      items[query] = count;
    }

    const writesSaved = this.totalSubmitted - this.totalDbWrites;

    return {
      currentBufferCount: currentSize,
      uniqueQueriesInBuffer: this.buffer.size,
      totalSubmitted: this.totalSubmitted,
      totalDbWrites: this.totalDbWrites,
      writesSaved,
      writeReductionRate: this.totalSubmitted > 0 ? ((writesSaved / this.totalSubmitted) * 100).toFixed(1) + '%' : '0.0%',
      bufferItems: items,
      lastFlushTime: new Date(this.lastFlushTime).toLocaleTimeString(),
      settings: {
        maxBatchSize: this.maxBatchSize,
        flushIntervalMs: this.flushIntervalMs,
        slidingWindowMs: this.slidingWindowMs
      }
    };
  }
}

// Instantiate batch writer with standard parameters
// Buffer size: 50, flush interval: 5 seconds, sliding window: 5 minutes
export const batchWriter = new BatchWriter(50, 5000, 5 * 60 * 1000);
