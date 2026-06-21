const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const datasetPath = path.join(__dirname, '..', 'data', 'dataset.json');
const dbPath = path.join(__dirname, '..', 'data', 'typeahead.db');

function main() {
  if (!fs.existsSync(datasetPath)) {
    console.error(`Dataset not found at ${datasetPath}. Please run: npm run generate-data first.`);
    process.exit(1);
  }

  console.log(`Reading dataset from ${datasetPath}...`);
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));
  console.log(`Loaded ${dataset.length} queries from dataset.`);

  console.log(`Opening SQLite database at ${dbPath}...`);
  const db = new Database(dbPath);

  // Initialize schema in case import is run before server starts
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

    CREATE INDEX IF NOT EXISTS idx_queries_prefix_count ON queries (query, count DESC);
    CREATE INDEX IF NOT EXISTS idx_queries_prefix_recent ON queries (query, recent_count DESC);
    CREATE INDEX IF NOT EXISTS idx_search_log_timestamp ON search_log (timestamp);
    CREATE INDEX IF NOT EXISTS idx_search_log_query ON search_log (query);
  `);

  // Clear existing tables
  console.log("Clearing existing tables...");
  db.prepare("DELETE FROM queries").run();
  db.prepare("DELETE FROM search_log").run();
  db.prepare("VACUUM").run();

  console.log("Importing queries in bulk...");
  const insertStmt = db.prepare("INSERT INTO queries (query, count, recent_count) VALUES (?, ?, 0)");

  const start = Date.now();
  // Run insertions inside a transaction for speed
  const insertMany = db.transaction((items) => {
    for (const item of items) {
      insertStmt.run(item.query, item.count);
    }
  });

  insertMany(dataset);
  const end = Date.now();
  const timeTaken = ((end - start) / 1000).toFixed(2);

  console.log(`Successfully imported ${dataset.length} queries in ${timeTaken} seconds!`);
  
  // Verify count
  const count = db.prepare("SELECT COUNT(*) as total FROM queries").get().total;
  console.log(`Total queries in database: ${count}`);

  db.close();
}

main();
