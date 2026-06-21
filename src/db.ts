import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = path.join(dbDir, 'typeahead.db');
console.log(`Initializing SQLite database at: ${dbPath}`);

export const db = new Database(dbPath);

// Enable WAL mode for high concurrency
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

// Schema Initialization
db.exec(`
  CREATE TABLE IF NOT EXISTS queries (
    query TEXT PRIMARY KEY,
    count INTEGER DEFAULT 0,
    recent_count INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS search_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query TEXT,
    timestamp INTEGER
  );

  -- Index for standard alphabetical/prefix lookups sorted by historical count
  CREATE INDEX IF NOT EXISTS idx_queries_prefix_count 
  ON queries (query, count DESC);

  -- Index for prefix lookups sorted by recent popularity (recency-aware)
  CREATE INDEX IF NOT EXISTS idx_queries_prefix_recent 
  ON queries (query, recent_count DESC);

  -- Index to quickly clear or count old search logs
  CREATE INDEX IF NOT EXISTS idx_search_log_timestamp 
  ON search_log (timestamp);

  -- Index to query recent logs for a specific query
  CREATE INDEX IF NOT EXISTS idx_search_log_query 
  ON search_log (query);
`);

// Database statistics monitoring counters
export const dbStats = {
  reads: 0,
  writes: 0,
};

export function incrementDbReads() {
  dbStats.reads++;
}

export function incrementDbWrites() {
  dbStats.writes++;
}

/**
 * Searches the database for matching prefixes
 * @param prefix The query prefix to search
 * @param limit Maximum number of suggestions (default 10)
 * @param mode 'basic' (historical count) or 'enhanced' (recency-aware score)
 */
export function queryPrefix(prefix: string, limit: number = 10, mode: 'basic' | 'enhanced' = 'basic') {
  incrementDbReads();
  const searchPattern = `${prefix.toLowerCase()}%`;
  
  if (mode === 'enhanced') {
    // Recency-Aware Ranking
    // Formula: Score = historical_count + 10 * recent_count
    // We fetch matching queries ordered by this score
    const stmt = db.prepare(`
      SELECT query, count, recent_count, (count + 10 * recent_count) as score
      FROM queries
      WHERE query LIKE ?
      ORDER BY score DESC, count DESC
      LIMIT ?
    `);
    return stmt.all(searchPattern, limit) as { query: string; count: number; recent_count: number; score: number }[];
  } else {
    // Basic overall popularity ranking
    const stmt = db.prepare(`
      SELECT query, count, recent_count, count as score
      FROM queries
      WHERE query LIKE ?
      ORDER BY count DESC
      LIMIT ?
    `);
    return stmt.all(searchPattern, limit) as { query: string; count: number; recent_count: number; score: number }[];
  }
}

/**
 * Gets top globally popular queries
 */
export function getTopQueries(limit: number = 10, mode: 'basic' | 'enhanced' = 'basic') {
  incrementDbReads();
  if (mode === 'enhanced') {
    const stmt = db.prepare(`
      SELECT query, count, recent_count, (count + 10 * recent_count) as score
      FROM queries
      ORDER BY recent_count DESC, score DESC
      LIMIT ?
    `);
    return stmt.all(limit) as { query: string; count: number; recent_count: number; score: number }[];
  } else {
    const stmt = db.prepare(`
      SELECT query, count, recent_count, count as score
      FROM queries
      ORDER BY count DESC
      LIMIT ?
    `);
    return stmt.all(limit) as { query: string; count: number; recent_count: number; score: number }[];
  }
}
