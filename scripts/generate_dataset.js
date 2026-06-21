const fs = require('fs');
const path = require('path');

const prefixes = [
  "", "how to", "best", "easy", "learn", "buy", "what is", "where is", "cheap", "top",
  "guide to", "how do I", "simple", "advanced", "free", "quick", "ultimate", "diy", "online", "local",
  "get", "find", "new", "working with", "understanding", "mastering", "fixing", "installing", "setup", "build"
];

const adjectives = [
  "", "modern", "scalable", "fast", "premium", "healthy", "organic", "affordable", "smart", "wireless",
  "mechanical", "portable", "waterproof", "digital", "secure", "responsive", "flexible", "efficient", "automated", "cloud",
  "professional", "beginner", "interactive", "minimalist", "custom", "vintage", "eco friendly", "luxury", "compact", "silent"
];

const nouns = [
  "iphone", "javascript", "python", "react", "pizza", "coffee maker", "mechanical keyboard", "running shoes",
  "backpack", "laptop", "monitor", "electric bike", "docker", "kubernetes", "typescript", "sourdough bread",
  "yoga mat", "wireless headphones", "smartwatch", "hiking boots", "desk organizer", "air purifier", "gaming mouse",
  "plant food", "dog toy", "cat tree", "slow cooker", "air fryer", "blender", "water bottle",
  "gardening tools", "camping tent", "sleeping bag", "leather wallet", "sunglasses", "t-shirt", "hoodie",
  "workout plan", "weight loss guide", "cooking recipes", "travel itinerary", "flight booking", "hotel deals",
  "movie streaming", "music playlist", "podcast", "stock options", "crypto trading", "budget planner", "tax software",
  "real estate", "car insurance", "credit card", "personal loan", "home decor", "office chair", "standing desk",
  "led lights", "smart plug", "security camera", "robot vacuum", "hair dryer", "skin care serum", "makeup kit",
  "protein powder", "vitamins", "massage gun", "resistance bands", "dumbbells", "treadmill", "stationary bike",
  "board games", "jigsaw puzzle", "kindle books", "audiobooks", "language learning", "guitar lessons", "piano notes",
  "drawing tutorials", "watercolor paint", "crochet patterns", "sewing machine", "power drill", "tool set",
  "car wash kit", "phone mount", "dash cam", "baby stroller", "diaper bag", "kids toys", "school supplies",
  "math solver", "english grammar", "history timeline", "science experiment", "chemistry formulas", "physics calculator",
  "meditation app", "sleep sounds", "productivity tips", "time management", "resume template", "interview preparation"
];

const suffixes = [
  "", "online", "near me", "2026", "for beginners", "tutorial", "course", "review", "price", "guide",
  "free", "in new york", "on a budget", "using typescript", "step by step", "without code", "for work", "explained",
  "alternatives", "vs code", "best practices", "with example", "pdf download", "github", "documentation",
  "for sale", "in stock", "under $100", "reviews", "comparison", "hacks", "ideas", "templates", "for kids"
];

function generateUniqueQueries(targetCount) {
  console.log(`Generating ${targetCount} unique queries...`);
  const uniqueQueries = new Set();
  
  // Always include core queries so they are easy to search in demo
  const coreQueries = [
    "iphone", "iphone 15", "iphone charger", "java tutorial", "javascript", "typescript",
    "how to learn react", "best laptop 2026", "python for beginners", "docker setup guide",
    "kubernetes cluster tutorial", "how to bake sourdough", "best coffee maker review"
  ];
  coreQueries.forEach(q => uniqueQueries.add(q));

  while (uniqueQueries.size < targetCount) {
    const p = prefixes[Math.floor(Math.random() * prefixes.length)];
    const a = adjectives[Math.floor(Math.random() * adjectives.length)];
    const n = nouns[Math.floor(Math.random() * nouns.length)];
    const s = suffixes[Math.floor(Math.random() * suffixes.length)];
    
    // Combine terms, filter out extra spaces
    const query = [p, a, n, s]
      .map(str => str.trim())
      .filter(str => str.length > 0)
      .join(' ')
      .toLowerCase();
      
    if (query.length > 2 && query.length < 50) {
      uniqueQueries.add(query);
    }
  }

  return Array.from(uniqueQueries);
}

function generateZipfianDataset(queries) {
  console.log("Applying Zipfian count distribution...");
  const n = queries.length;
  // Zipf parameter s. Close to 1 means steep curve, lower means flatter.
  const s = 0.85; 
  const c = 1000000; // Scale factor for top query

  return queries.map((query, index) => {
    // Rank is index + 1
    const rank = index + 1;
    const count = Math.floor(c / Math.pow(rank, s)) + 1;
    return { query, count };
  });
}

function main() {
  const targetSize = 105000; // slightly above 100k to ensure buffer
  const queries = generateUniqueQueries(targetSize);
  const dataset = generateZipfianDataset(queries);

  const outputDir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(outputDir, 'dataset.json');
  console.log(`Writing dataset to ${outputPath}...`);
  fs.writeFileSync(outputPath, JSON.stringify(dataset, null, 2), 'utf-8');
  console.log(`Successfully generated dataset with ${dataset.length} queries!`);
}

main();
