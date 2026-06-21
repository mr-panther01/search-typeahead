import { ConsistentHashRing } from './hashring';
import { queryPrefix } from './db';

interface CacheEntry {
  suggestions: any[];
  expiryTime: number;
}

export class CacheNode {
  public name: string;
  private cache: Map<string, CacheEntry>;
  public hits: number = 0;
  public misses: number = 0;
  public requests: number = 0;

  constructor(name: string) {
    this.name = name;
    this.cache = new Map();
  }

  public get(key: string): any[] | null {
    this.requests++;
    const entry = this.cache.get(key);
    
    if (!entry) {
      this.misses++;
      return null;
    }
    
    // Check if expired
    if (Date.now() > entry.expiryTime) {
      this.cache.delete(key);
      this.misses++;
      return null;
    }

    this.hits++;
    return entry.suggestions;
  }

  public set(key: string, value: any[], ttlMs: number): void {
    const expiryTime = Date.now() + ttlMs;
    this.cache.set(key, { suggestions: value, expiryTime });
  }

  public delete(key: string): void {
    this.cache.delete(key);
  }

  public clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    this.requests = 0;
  }

  public getStats() {
    return {
      name: this.name,
      requests: this.requests,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.requests > 0 ? ((this.hits / this.requests) * 100).toFixed(1) + '%' : '0.0%',
      size: this.cache.size,
      keys: Array.from(this.cache.keys()),
    };
  }
}

export class CacheManager {
  private ring: ConsistentHashRing;
  private nodes: Map<string, CacheNode>;
  private defaultTtlMs: number;

  constructor(nodeNames: string[], virtualNodes = 100, defaultTtlMs = 30000) {
    this.ring = new ConsistentHashRing(virtualNodes);
    this.nodes = new Map();
    this.defaultTtlMs = defaultTtlMs;

    for (const name of nodeNames) {
      this.addNode(name);
    }
  }

  public addNode(name: string): void {
    this.ring.addNode(name);
    this.nodes.set(name, new CacheNode(name));
  }

  public removeNode(name: string): void {
    this.ring.removeNode(name);
    this.nodes.delete(name);
  }

  /**
   * Fetches suggestions. First checks consistent-hashed cache node, falls back to DB on miss.
   */
  public getSuggestions(prefix: string, mode: 'basic' | 'enhanced' = 'basic') {
    const cleanedPrefix = prefix.trim().toLowerCase();
    
    // Resolve node responsible for this prefix key
    // We append the mode to the key so basic and enhanced caches don't clash
    const cacheKey = `${cleanedPrefix}:${mode}`;
    const nodeName = this.ring.getNode(cacheKey);

    if (!nodeName) {
      // Fallback directly to DB if ring is empty
      const dbStart = Date.now();
      const suggestions = queryPrefix(cleanedPrefix, 10, mode);
      return {
        suggestions,
        node: 'Direct-DB',
        status: 'miss',
        latencyMs: Date.now() - dbStart,
      };
    }

    const node = this.nodes.get(nodeName)!;
    const start = Date.now();

    // Check Cache
    const cached = node.get(cacheKey);
    if (cached !== null) {
      return {
        suggestions: cached,
        node: nodeName,
        status: 'hit',
        latencyMs: Date.now() - start,
      };
    }

    // Cache Miss -> Query SQLite
    const dbStart = Date.now();
    const suggestions = queryPrefix(cleanedPrefix, 10, mode);
    const dbLatency = Date.now() - dbStart;

    // Cache result in the resolved node
    node.set(cacheKey, suggestions, this.defaultTtlMs);

    return {
      suggestions,
      node: nodeName,
      status: 'miss',
      latencyMs: dbLatency,
    };
  }

  /**
   * Invalidates cached keys for all prefixes of the query that was updated.
   * e.g., for query "iphone", we invalidate "i", "ip", "iph", "ipho", "iphon", "iphone".
   */
  public invalidateQueryPrefixes(query: string): void {
    const cleaned = query.trim().toLowerCase();
    
    // Loop through all prefix lengths
    for (let i = 1; i <= cleaned.length; i++) {
      const prefix = cleaned.substring(0, i);
      
      // Invalidate both basic and enhanced cache entries for this prefix
      for (const mode of ['basic', 'enhanced']) {
        const cacheKey = `${prefix}:${mode}`;
        const nodeName = this.ring.getNode(cacheKey);
        
        if (nodeName) {
          const node = this.nodes.get(nodeName);
          if (node) {
            node.delete(cacheKey);
          }
        }
      }
    }
  }

  public getDebugInfo(prefix: string) {
    const cleanedPrefix = prefix.trim().toLowerCase();
    const basicKey = `${cleanedPrefix}:basic`;
    const enhancedKey = `${cleanedPrefix}:enhanced`;
    
    const basicNode = this.ring.getNode(basicKey);
    const enhancedNode = this.ring.getNode(enhancedKey);
    
    return {
      prefix: cleanedPrefix,
      routing: {
        basic: {
          key: basicKey,
          node: basicNode,
          cached: basicNode ? this.nodes.get(basicNode)!.getStats().keys.includes(basicKey) : false,
        },
        enhanced: {
          key: enhancedKey,
          node: enhancedNode,
          cached: enhancedNode ? this.nodes.get(enhancedNode)!.getStats().keys.includes(enhancedKey) : false,
        }
      }
    };
  }

  public clearAllCaches(): void {
    for (const node of this.nodes.values()) {
      node.clear();
    }
  }

  public getStats() {
    let totalRequests = 0;
    let totalHits = 0;
    let totalMisses = 0;
    const nodeStats = [];

    for (const node of this.nodes.values()) {
      const stats = node.getStats();
      totalRequests += stats.requests;
      totalHits += stats.hits;
      totalMisses += stats.misses;
      nodeStats.push(stats);
    }

    return {
      totalRequests,
      totalHits,
      totalMisses,
      hitRate: totalRequests > 0 ? ((totalHits / totalRequests) * 100).toFixed(1) + '%' : '0.0%',
      nodes: nodeStats,
      ringLayout: this.ring.getRingDetails(),
    };
  }
}

// Instantiate cache manager with 3 nodes
export const cacheManager = new CacheManager(['Cache-Node-1', 'Cache-Node-2', 'Cache-Node-3']);
