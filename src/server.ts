import express from 'express';
import cors from 'cors';
import path from 'path';
import { db, getTopQueries } from './db';
import { cacheManager } from './cache';
import { batchWriter } from './batchwriter';

const app = express();
const port = process.env.PORT || 3000;

// Enable CORS and body parsing
app.use(cors());
app.use(express.json());

// Serve static frontend files from 'public' directory
app.use(express.static(path.join(__dirname, '..', 'public')));

/**
 * GET /suggest?q=<prefix>&mode=<basic|enhanced>
 * Returns up to 10 prefix-matching suggestions.
 */
app.get('/suggest', (req, res) => {
  const prefix = (req.query.q as string) || '';
  const mode = (req.query.mode as 'basic' | 'enhanced') || 'basic';

  if (!prefix.trim()) {
    // Return empty list or top trending globally if prefix is empty
    const globalTop = getTopQueries(10, mode);
    return res.json({
      suggestions: globalTop,
      node: 'Direct-DB',
      status: 'hit',
      latencyMs: 0,
    });
  }

  try {
    const result = cacheManager.getSuggestions(prefix, mode);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /search
 * Submits a search query. Buffers writes using BatchWriter.
 */
app.post('/search', (req, res) => {
  const { query } = req.body;

  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Search query is required and must be a string.' });
  }

  try {
    batchWriter.addQuery(query);
    res.json({ message: 'Searched' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /cache/debug?prefix=<prefix>
 * Returns consistent hashing routing details and cache hit details.
 */
app.get('/cache/debug', (req, res) => {
  const prefix = (req.query.prefix as string) || '';
  
  try {
    const debugInfo = cacheManager.getDebugInfo(prefix);
    res.json(debugInfo);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /stats
 * Exposes detailed system performance, cache, and database statistics.
 */
app.get('/stats', (req, res) => {
  try {
    const totalQueriesCount = db.prepare("SELECT COUNT(*) as total FROM queries").get() as { total: number };
    const totalLogsCount = db.prepare("SELECT COUNT(*) as total FROM search_log").get() as { total: number };
    
    // Fetch top 10 historical queries
    const topHistorical = getTopQueries(10, 'basic');
    // Fetch top 10 trending queries
    const topTrending = getTopQueries(10, 'enhanced');

    const stats = {
      database: {
        totalQueries: totalQueriesCount.total,
        totalRecentLogs: totalLogsCount.total,
        reads: db.prepare("SELECT COUNT(*) FROM queries").get() ? require('./db').dbStats.reads : 0,
        writes: require('./db').dbStats.writes,
      },
      cache: cacheManager.getStats(),
      batch: batchWriter.getStats(),
      topHistorical,
      topTrending,
      system: {
        memory: process.memoryUsage(),
        uptime: Math.round(process.uptime()),
      }
    };
    
    res.json(stats);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /cache/clear
 * Clears all cached suggestions.
 */
app.post('/cache/clear', (req, res) => {
  try {
    cacheManager.clearAllCaches();
    res.json({ message: 'All cache nodes cleared.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /batch/flush
 * Forces immediate flush of batch buffer.
 */
app.post('/batch/flush', (req, res) => {
  try {
    batchWriter.flush();
    res.json({ message: 'Batch queue flushed successfully.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /batch/config
 * Reconfigures batch write settings.
 */
app.post('/batch/config', (req, res) => {
  const { maxBatchSize, flushIntervalMs, slidingWindowMs } = req.body;
  
  if (
    typeof maxBatchSize !== 'number' || 
    typeof flushIntervalMs !== 'number' || 
    typeof slidingWindowMs !== 'number'
  ) {
    return res.status(400).json({ error: 'maxBatchSize, flushIntervalMs, and slidingWindowMs are required and must be numbers.' });
  }

  try {
    batchWriter.reconfigure(maxBatchSize, flushIntervalMs, slidingWindowMs);
    res.json({ message: 'Batch configuration updated.', settings: batchWriter.getStats().settings });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Start Server
app.listen(port, () => {
  console.log(`==================================================`);
  console.log(`Search Typeahead server running at: http://localhost:${port}`);
  console.log(`==================================================`);
});
