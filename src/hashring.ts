export class ConsistentHashRing {
  private virtualNodes: number;
  private ring: Map<number, string>; // hash -> physical node name
  private keys: number[]; // sorted list of hashes

  constructor(virtualNodes = 100) {
    this.virtualNodes = virtualNodes;
    this.ring = new Map();
    this.keys = [];
  }

  /**
   * FNV-1a 32-bit hashing algorithm.
   * Fast, uniform, and pure Javascript.
   */
  private hash(str: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      // Integer multiplication using bitwise shifts
      hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return hash >>> 0; // Convert to unsigned 32-bit integer
  }

  /**
   * Adds a physical cache node to the hash ring by creating virtual nodes.
   */
  public addNode(node: string): void {
    for (let i = 0; i < this.virtualNodes; i++) {
      const vNodeKey = `${node}-vnode-${i}`;
      const h = this.hash(vNodeKey);
      this.ring.set(h, node);
      this.keys.push(h);
    }
    this.keys.sort((a, b) => a - b);
  }

  /**
   * Removes a physical cache node from the hash ring.
   */
  public removeNode(node: string): void {
    for (let i = 0; i < this.virtualNodes; i++) {
      const vNodeKey = `${node}-vnode-${i}`;
      const h = this.hash(vNodeKey);
      this.ring.delete(h);
    }
    this.keys = Array.from(this.ring.keys()).sort((a, b) => a - b);
  }

  /**
   * Gets the physical cache node mapped to the given key.
   */
  public getNode(key: string): string | null {
    if (this.ring.size === 0) return null;
    const h = this.hash(key);
    
    // Binary search for the first virtual node hash >= key hash
    let low = 0;
    let high = this.keys.length - 1;
    let idx = 0;
    
    if (h > this.keys[high]) {
      // Wrap around to the start of the ring
      idx = 0;
    } else {
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (this.keys[mid] >= h) {
          idx = mid;
          high = mid - 1; // Look for a closer node
        } else {
          low = mid + 1;
        }
      }
    }
    
    const nodeHash = this.keys[idx];
    return this.ring.get(nodeHash) || null;
  }

  /**
   * Returns details of the ring for debug and frontend visualization.
   */
  public getRingDetails(): { node: string; hashes: number[] }[] {
    const nodesMap = new Map<string, number[]>();
    for (const [hash, node] of this.ring.entries()) {
      if (!nodesMap.has(node)) {
        nodesMap.set(node, []);
      }
      nodesMap.get(node)!.push(hash);
    }
    
    return Array.from(nodesMap.entries()).map(([node, hashes]) => ({
      node,
      hashes: hashes.sort((a, b) => a - b),
    }));
  }
}
