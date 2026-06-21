// Application State
let currentMode = 'basic'; // 'basic' or 'enhanced'
let currentTrendTab = 'hist'; // 'hist' or 'recent'
let suggestions = [];
let selectedIndex = -1;
let latencyHistory = []; // Track latencies to calculate p95

// DOM Elements
const searchInput = document.getElementById('search-input');
const suggestionsDropdown = document.getElementById('suggestions-dropdown');
const searchSpinner = document.getElementById('search-spinner');
const clearInputBtn = document.getElementById('clear-input-btn');
const submitSearchBtn = document.getElementById('submit-search-btn');
const modeBasicBtn = document.getElementById('mode-basic-btn');
const modeEnhancedBtn = document.getElementById('mode-enhanced-btn');
const searchResponseBox = document.getElementById('search-response-box');

// KPI elements
const kpiHitRate = document.querySelector('#kpi-hitrate .kpi-value');
const kpiLatency = document.querySelector('#kpi-latency .kpi-value');

// Debugger Element
const routingDebugDisplay = document.getElementById('routing-debug-display');

// Simulator Elements
const simQueriesBtn = document.getElementById('sim-queries-btn');
const simSpikeBtn = document.getElementById('sim-spike-btn');
const clearCacheBtn = document.getElementById('clear-cache-btn');
const simStatus = document.getElementById('sim-status');

// Batch Queue Elements
const batchSavedBadge = document.getElementById('batch-saved-badge');
const batchBufferSize = document.getElementById('batch-buffer-size');
const batchReductionRate = document.getElementById('batch-reduction-rate');
const batchProgress = document.getElementById('batch-progress');
const batchBufferItems = document.getElementById('batch-buffer-items');
const flushBatchBtn = document.getElementById('flush-batch-btn');
const configBatchBtn = document.getElementById('config-batch-btn');
const batchConfigForm = document.getElementById('batch-config-form');
const cfgMaxSize = document.getElementById('cfg-max-size');
const cfgInterval = document.getElementById('cfg-interval');
const cfgWindow = document.getElementById('cfg-window');
const cfgSaveBtn = document.getElementById('cfg-save-btn');
const cfgCancelBtn = document.getElementById('cfg-cancel-btn');

// DB Monitor Elements
const dbTotalQueries = document.getElementById('db-total-queries');
const dbTotalLogs = document.getElementById('db-total-logs');
const dbReads = document.getElementById('db-reads');
const dbWrites = document.getElementById('db-writes');

// Cache Monitor Elements
const cacheNodesContainer = document.getElementById('cache-nodes-container');

// Trending list Elements
const trendTabHist = document.getElementById('trend-tab-hist');
const trendTabRecent = document.getElementById('trend-tab-recent');
const trendsListContainer = document.getElementById('trends-list-container');

// Core API Functions

// Helper: Debounce function to limit API calls
function debounce(func, delay) {
  let timeoutId;
  return function (...args) {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
    timeoutId = setTimeout(() => {
      func.apply(this, args);
    }, delay);
  };
}

// Fetch suggestions from the backend
async function fetchSuggestions(query) {
  if (!query.trim()) {
    hideDropdown();
    return;
  }

  searchSpinner.style.display = 'block';
  clearInputBtn.style.display = 'none';

  try {
    const res = await fetch(`/suggest?q=${encodeURIComponent(query)}&mode=${currentMode}`);
    const data = await res.json();
    
    suggestions = data.suggestions || [];
    selectedIndex = -1;
    
    // Track latency
    latencyHistory.push(data.latencyMs);
    if (latencyHistory.length > 100) latencyHistory.shift(); // keep last 100
    
    renderSuggestions(query);
    renderRoutingDebug(query, data);
    updateGlobalLatencyKPI();
  } catch (err) {
    console.error('Error fetching suggestions:', err);
  } finally {
    searchSpinner.style.display = 'none';
    clearInputBtn.style.display = 'block';
  }
}

// Set up debounced search listener (250ms delay)
const debouncedFetch = debounce((val) => fetchSuggestions(val), 250);

// Submit search query to the database (POST /search)
async function submitSearch(query) {
  if (!query || !query.trim()) return;
  
  searchResponseBox.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-muted"></i> Submitting search...`;
  hideDropdown();

  try {
    const res = await fetch('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query.trim() }),
    });
    const data = await res.json();

    searchResponseBox.innerHTML = `
      <div class="response-success">
        <i class="fa-solid fa-circle-check"></i>
        <span>API Response: ${JSON.stringify(data)} (Buffered search for <strong>"${query}"</strong>)</span>
      </div>
    `;
    
    searchInput.value = '';
    clearInputBtn.style.display = 'none';
    
    // Quick refresh of stats
    fetchStats();
  } catch (err) {
    searchResponseBox.innerHTML = `<span class="text-danger"><i class="fa-solid fa-triangle-exclamation"></i> Error: ${err.message}</span>`;
  }
}

// UI Rendering Functions

function renderSuggestions(typedVal) {
  if (suggestions.length === 0) {
    suggestionsDropdown.innerHTML = `<div class="no-suggestions">No suggestions match "${typedVal}"</div>`;
    suggestionsDropdown.style.display = 'block';
    return;
  }

  // Escape special regex chars
  const escapedVal = typedVal.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
  const regex = new RegExp(`^(${escapedVal})`, 'i');

  suggestionsDropdown.innerHTML = suggestions
    .map((item, idx) => {
      // Highlight matching prefix
      const match = item.query.match(regex);
      let queryHtml = item.query;
      if (match) {
        queryHtml = `<strong>${match[0]}</strong>${item.query.substring(match[0].length)}`;
      }

      // If enhanced ranking, show both count and recent count
      let statsHtml = `<span class="suggestion-count"><i class="fa-solid fa-magnifying-glass"></i> ${item.count}</span>`;
      if (currentMode === 'enhanced' && item.recent_count > 0) {
        statsHtml = `
          <span class="suggestion-recent-badge"><i class="fa-solid fa-fire"></i> +${item.recent_count}</span>
          ${statsHtml}
        `;
      }

      return `
        <div class="suggestion-item" data-index="${idx}">
          <span class="suggestion-text">${queryHtml}</span>
          <div class="suggestion-meta">
            ${statsHtml}
          </div>
        </div>
      `;
    })
    .join('');

  suggestionsDropdown.style.display = 'block';

  // Add click listeners to items
  document.querySelectorAll('.suggestion-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      const idx = parseInt(item.getAttribute('data-index'));
      const selectedQuery = suggestions[idx].query;
      searchInput.value = selectedQuery;
      submitSearch(selectedQuery);
    });
  });
}

function hideDropdown() {
  suggestionsDropdown.style.display = 'none';
  suggestionsDropdown.innerHTML = '';
  selectedIndex = -1;
}

function highlightSuggestion() {
  const items = document.querySelectorAll('.suggestion-item');
  items.forEach((item, idx) => {
    if (idx === selectedIndex) {
      item.classList.add('active');
      // Scroll into view if needed
      item.scrollIntoView({ block: 'nearest' });
      // Update input text to reflect highlighted suggestion
      searchInput.value = suggestions[idx].query;
    } else {
      item.classList.remove('active');
    }
  });
}

// Render trace info for consistent hashing cache routing
async function renderRoutingDebug(prefix, suggestResponse) {
  try {
    const res = await fetch(`/cache/debug?prefix=${encodeURIComponent(prefix)}`);
    const debug = await res.json();
    
    const key = currentMode === 'basic' ? debug.routing.basic : debug.routing.enhanced;
    const badgeClass = suggestResponse.status === 'hit' ? 'badge-hit' : 'badge-miss';
    
    routingDebugDisplay.innerHTML = `
      <div class="route-step">
        <span>Prefix Key:</span>
        <span class="node-pill" style="background: rgba(99,102,241,0.1); border-color: rgba(99,102,241,0.2); color: var(--text-primary); font-family: monospace;">"${key.key}"</span>
      </div>
      <div class="route-step">
        <span>Consistent Hash Ring Target:</span>
        <span class="node-pill"><i class="fa-solid fa-server"></i> ${key.node || 'None'}</span>
      </div>
      <div class="route-step">
        <span>Cache Status:</span>
        <span class="badge ${badgeClass}">${suggestResponse.status.toUpperCase()}</span>
        <span class="latency-indicator">(${suggestResponse.latencyMs}ms read time)</span>
      </div>
    `;
  } catch (err) {
    console.error('Error fetching routing debug:', err);
  }
}

// Calculate and show Average Latency KPI (and support showing 95th percentile in tooltip or logs)
function updateGlobalLatencyKPI() {
  if (latencyHistory.length === 0) return;
  const avg = latencyHistory.reduce((a, b) => a + b, 0) / latencyHistory.length;
  kpiLatency.textContent = `${avg.toFixed(1)}ms`;
}

// Fetch all system statistics from the backend
async function fetchStats() {
  try {
    const res = await fetch('/stats');
    const stats = await res.json();

    // 1. Update Global KPI Hit Rate
    kpiHitRate.textContent = stats.cache.hitRate;

    // 2. Update Database Monitor Card
    dbTotalQueries.textContent = stats.database.totalQueries.toLocaleString();
    dbTotalLogs.textContent = stats.database.totalRecentLogs.toLocaleString();
    dbReads.textContent = stats.database.reads.toLocaleString();
    dbWrites.textContent = stats.database.writes.toLocaleString();

    // 3. Update Batch Buffer Monitor Card
    const batch = stats.batch;
    batchSavedBadge.textContent = `Writes Saved: ${batch.writesSaved.toLocaleString()}`;
    batchBufferSize.textContent = `${batch.currentBufferCount} / ${batch.settings.maxBatchSize}`;
    batchReductionRate.textContent = batch.writeReductionRate;
    
    // Update progress bar
    const progressPercent = Math.min((batch.currentBufferCount / batch.settings.maxBatchSize) * 100, 100);
    batchProgress.style.width = `${progressPercent}%`;

    // Render buffered items list
    const bufferItems = Object.entries(batch.bufferItems);
    if (bufferItems.length === 0) {
      batchBufferItems.innerHTML = `<span class="placeholder-text">Buffer is empty. Searches write here first.</span>`;
    } else {
      batchBufferItems.innerHTML = bufferItems
        .map(([q, count]) => `
          <span class="buffer-item-pill">
            ${q} <strong>x${count}</strong>
          </span>
        `)
        .join('');
    }

    // 4. Update Cache Nodes list
    cacheNodesContainer.innerHTML = stats.cache.nodes
      .map((node) => {
        const keysList = node.keys.length > 0 
          ? `Keys cached: ${node.keys.slice(0, 3).map(k => k.split(':')[0]).join(', ')}${node.keys.length > 3 ? '...' : ''}` 
          : 'No keys cached';
          
        return `
          <div class="node-card">
            <div class="node-header">
              <span class="node-title">${node.name}</span>
              <span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-secondary);">${node.size} keys</span>
            </div>
            <div class="node-kpis">
              <div>
                <span>Requests</span>
                <strong>${node.requests}</strong>
              </div>
              <div>
                <span>Hits</span>
                <strong>${node.hits}</strong>
              </div>
              <div>
                <span>Misses</span>
                <strong>${node.misses}</strong>
              </div>
              <div>
                <span>Hit Rate</span>
                <strong style="color: var(--secondary-color);">${node.hitRate}</strong>
              </div>
            </div>
            <div class="node-keys-preview" title="${node.keys.join(', ')}">
              ${keysList}
            </div>
          </div>
        `;
      })
      .join('');

    // 5. Update Trending Lists
    renderTrendingList(stats);

  } catch (err) {
    console.error('Error fetching stats:', err);
  }
}

// Render trending search charts list
function renderTrendingList(stats) {
  const list = currentTrendTab === 'hist' ? stats.topHistorical : stats.topTrending;
  
  if (!list || list.length === 0) {
    trendsListContainer.innerHTML = `<p class="placeholder-text">No trend data available.</p>`;
    return;
  }

  trendsListContainer.innerHTML = list
    .map((item, index) => {
      let statDisplay = `count: ${item.count}`;
      if (currentTrendTab === 'recent') {
        statDisplay = `Score: ${item.score} (+${item.recent_count} recent)`;
      }
      return `
        <div class="trend-row" style="cursor: pointer;" onclick="searchQueryDirectly('${item.query}')">
          <div>
            <span class="trend-rank">#${index + 1}</span>
            <span class="trend-query">${item.query}</span>
          </div>
          <span class="trend-stat">${statDisplay}</span>
        </div>
      `;
    })
    .join('');
}

// Search helper clicked from trending list
window.searchQueryDirectly = function(q) {
  searchInput.value = q;
  submitSearch(q);
};

// Search simulator functions
async function runQuerySimulation() {
  simStatus.textContent = "Simulating random search activity...";
  simQueriesBtn.disabled = true;

  // We fetch a list of queries to sample from
  const mockSearches = [
    "iphone 15 pro", "iphone 15 pro", "iphone charger fast", "java tutorial",
    "python programming", "javascript vs typescript", "best pizza recipe",
    "kubernetes cluster tutorial", "how to bake sourdough", "easy chocolate chip cookies",
    "wireless mouse mx master", "netflix shows", "weather tomorrow", "weather tomorrow",
    "hotel booking deals", "spotify top hits", "docker container setup", "standing desk reviews",
    "led lights", "protein powder", "vitamins", "guitar lessons for beginners"
  ];

  try {
    let completed = 0;
    const promises = [];

    // Trigger 50 requests
    for (let i = 0; i < 50; i++) {
      const q = mockSearches[Math.floor(Math.random() * mockSearches.length)];
      
      const p = fetch('/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      }).then(() => {
        completed++;
        simStatus.textContent = `Completed ${completed}/50 simulated searches...`;
      });
      
      promises.push(p);
      // Stagger slightly so they look live
      await new Promise(r => setTimeout(r, 20));
    }

    await Promise.all(promises);
    simStatus.textContent = "Completed 50 searches! Buffer filled and will flush shortly.";
    fetchStats();
  } catch (err) {
    simStatus.textContent = `Simulation Error: ${err.message}`;
  } finally {
    simQueriesBtn.disabled = false;
  }
}

async function runSpikeSimulation() {
  const spikeQuery = "playstation 6";
  simStatus.textContent = `Simulating a trend spike for "${spikeQuery}"...`;
  simSpikeBtn.disabled = true;

  try {
    let completed = 0;
    const promises = [];

    // Send 25 searches for playstation 6 in a burst
    for (let i = 0; i < 25; i++) {
      const p = fetch('/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: spikeQuery }),
      }).then(() => {
        completed++;
        simStatus.textContent = `Spiked: sent ${completed}/25 searches for "${spikeQuery}"...`;
      });
      promises.push(p);
      await new Promise(r => setTimeout(r, 10));
    }

    await Promise.all(promises);
    simStatus.textContent = `Trend spike sent! Forcing immediate flush to show trends...`;
    
    // Force batch flush so recent_count gets updated instantly in SQLite
    await fetch('/batch/flush', { method: 'POST' });
    
    simStatus.textContent = `Trend spike for "${spikeQuery}" flushed! Check out the "Enhanced" suggest mode or "Recent Trending" chart.`;
    fetchStats();
  } catch (err) {
    simStatus.textContent = `Spike Simulation Error: ${err.message}`;
  } finally {
    simSpikeBtn.disabled = false;
  }
}

async function clearAllCaches() {
  simStatus.textContent = "Clearing caches...";
  try {
    const res = await fetch('/cache/clear', { method: 'POST' });
    const data = await res.json();
    simStatus.textContent = data.message;
    fetchStats();
  } catch (err) {
    simStatus.textContent = `Error clearing cache: ${err.message}`;
  }
}

// Event Listeners Configuration

// Search input key events
searchInput.addEventListener('input', (e) => {
  const val = e.target.value;
  if (!val.trim()) {
    hideDropdown();
    clearInputBtn.style.display = 'none';
    return;
  }
  clearInputBtn.style.display = 'block';
  debouncedFetch(val);
});

searchInput.addEventListener('keydown', (e) => {
  const items = document.querySelectorAll('.suggestion-item');
  
  if (suggestionsDropdown.style.display === 'none' || items.length === 0) {
    if (e.key === 'Enter') {
      submitSearch(searchInput.value);
    }
    return;
  }

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    selectedIndex = (selectedIndex + 1) % items.length;
    highlightSuggestion();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    selectedIndex = (selectedIndex - 1 + items.length) % items.length;
    highlightSuggestion();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
      const q = suggestions[selectedIndex].query;
      searchInput.value = q;
      submitSearch(q);
    } else {
      submitSearch(searchInput.value);
    }
  } else if (e.key === 'Escape') {
    hideDropdown();
  }
});

// Hide dropdown when clicking outside
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-wrapper')) {
    hideDropdown();
  }
});

clearInputBtn.addEventListener('click', () => {
  searchInput.value = '';
  clearInputBtn.style.display = 'none';
  hideDropdown();
  searchInput.focus();
});

submitSearchBtn.addEventListener('click', () => {
  submitSearch(searchInput.value);
});

// Toggle search modes
modeBasicBtn.addEventListener('click', () => {
  currentMode = 'basic';
  modeBasicBtn.classList.add('active');
  modeEnhancedBtn.classList.remove('active');
  if (searchInput.value.trim()) {
    fetchSuggestions(searchInput.value);
  }
});

modeEnhancedBtn.addEventListener('click', () => {
  currentMode = 'enhanced';
  modeEnhancedBtn.classList.add('active');
  modeBasicBtn.classList.remove('active');
  if (searchInput.value.trim()) {
    fetchSuggestions(searchInput.value);
  }
});

// Trending list tabs toggle
trendTabHist.addEventListener('click', () => {
  currentTrendTab = 'hist';
  trendTabHist.classList.add('active');
  trendTabRecent.classList.remove('active');
  fetchStats();
});

trendTabRecent.addEventListener('click', () => {
  currentTrendTab = 'recent';
  trendTabRecent.classList.add('active');
  trendTabHist.classList.remove('active');
  fetchStats();
});

// Batch controls listeners
flushBatchBtn.addEventListener('click', async () => {
  try {
    const res = await fetch('/batch/flush', { method: 'POST' });
    const data = await res.json();
    simStatus.textContent = data.message;
    fetchStats();
  } catch (err) {
    simStatus.textContent = `Flush Error: ${err.message}`;
  }
});

configBatchBtn.addEventListener('click', async () => {
  if (batchConfigForm.style.display === 'none') {
    // Populate configurations
    try {
      const res = await fetch('/stats');
      const data = await res.json();
      cfgMaxSize.value = data.batch.settings.maxBatchSize;
      cfgInterval.value = data.batch.settings.flushIntervalMs;
      cfgWindow.value = data.batch.settings.slidingWindowMs;
      batchConfigForm.style.display = 'block';
    } catch (err) {
      console.error(err);
    }
  } else {
    batchConfigForm.style.display = 'none';
  }
});

cfgCancelBtn.addEventListener('click', () => {
  batchConfigForm.style.display = 'none';
});

cfgSaveBtn.addEventListener('click', async () => {
  const maxSize = parseInt(cfgMaxSize.value);
  const interval = parseInt(cfgInterval.value);
  const windowMs = parseInt(cfgWindow.value);

  try {
    const res = await fetch('/batch/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        maxBatchSize: maxSize,
        flushIntervalMs: interval,
        slidingWindowMs: windowMs
      })
    });
    const data = await res.json();
    simStatus.textContent = data.message;
    batchConfigForm.style.display = 'none';
    fetchStats();
  } catch (err) {
    simStatus.textContent = `Config Save Error: ${err.message}`;
  }
});

// Simulator click listeners
simQueriesBtn.addEventListener('click', runQuerySimulation);
simSpikeBtn.addEventListener('click', runSpikeSimulation);
clearCacheBtn.addEventListener('click', clearAllCaches);

// Initialize Page
function init() {
  fetchStats();
  // Poll stats every 1 second to update real-time dashboards
  setInterval(fetchStats, 1000);
}

document.addEventListener('DOMContentLoaded', init);
