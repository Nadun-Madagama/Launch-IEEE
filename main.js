// ============================================================================
// 🌌 ZETA-26 RELIC RING SIMULATOR - SYSTEM CONTROL LOGIC
// ============================================================================
// Built for Launch 26 · IEEE CS University of Kelaniya
// Author: Antigravity Pair-Programmer (Gemini 3.5 Flash)
// Description: Core simulation script containing graph theory, base arithmetic,
//              serialization, interactive canvas, and telemetry log management.
// ============================================================================

// ----------------------------------------------------------------------------
// 1. GLOBAL STATE DEFINITION
// ----------------------------------------------------------------------------
const STATE = {
  config: null,         // Parsed universe-config.json
  nodes: {},            // Map of active planet node objects
  deadNodes: new Set(), // Set of offline planetary node IDs
  selectedNodeId: null, // Planet currently selected for inspection
  lastResult: null,     // Telemetry results from the last transmission
  showLabels: true,     // Toggle text labels on the canvas
  showGrid: true,       // Toggle coordinate grid lines
  
  // Canvas View Parameters (Zoom & Pan)
  view: {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    isDragging: false,
    dragStart: { x: 0, y: 0 }
  },
  
  // Animation Telemetry
  animation: {
    packets: [],        // Packets currently in transit
    isRunning: false,
    frameId: null
  }
};

// ----------------------------------------------------------------------------
// 2. BOOTSTRAP / INITIALIZATION
// ----------------------------------------------------------------------------
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

function initApp() {
  setupDomEvents();
  attemptDefaultLoad();
}

// Attempt to load default universe-config.json automatically
async function attemptDefaultLoad() {
  addLog("System diagnostic initiated. Checking for local config server...", "info");
  try {
    const response = await fetch('universe-config.json');
    if (!response.ok) throw new Error("HTTP response status error");
    const data = await response.json();
    initializeSystem(data);
    addLog("Automatic initialization successful. Universe map loaded.", "success");
    document.getElementById('ingestionOverlay').style.opacity = '0';
    setTimeout(() => {
      document.getElementById('ingestionOverlay').style.display = 'none';
    }, 250);
  } catch (err) {
    addLog("Auto-fetch blocked by browser CORS security (or file missing). Awaiting manual config ingestion...", "warning");
    // Show overlay for manual upload
    document.getElementById('ingestionOverlay').style.display = 'flex';
  }
}

// ----------------------------------------------------------------------------
// 3. CONFIGURATION INGESTION & VALIDATION (Milestone M1)
// ----------------------------------------------------------------------------
function initializeSystem(configData) {
  try {
    validateConfigSchema(configData);
    
    STATE.config = configData;
    STATE.nodes = {};
    STATE.deadNodes.clear();
    STATE.lastResult = null;
    
    // Ingest nodes
    configData.nodes.forEach(node => {
      STATE.nodes[node.id] = { ...node };
    });
    
    // Populating UI Dropdowns and Reference Table
    populateUISelects();
    renderPlanetList();
    renderTechnicalConstants();
    
    // Canvas Initialization
    setupCanvas();
    resetView();
    drawUniverse();
    setupCanvasEvents();
    drawStarfield();
    
    // Update Header Status
    updateSystemStatus();
    
    // Enable Form Controls
    document.getElementById('originSelect').disabled = false;
    document.getElementById('destSelect').disabled = false;
    document.getElementById('msgPayload').disabled = false;
    document.getElementById('transmitBtn').disabled = false;
    
    addLog(`Ingestion nominal. Active planets mapped: ${Object.keys(STATE.nodes).join(', ')}`, "success");
  } catch (error) {
    showIngestionError(`Ingestion Failed: ${error.message}`);
    throw error;
  }
}

// Validate structure of uploaded config JSON
function validateConfigSchema(data) {
  if (!data || typeof data !== 'object') throw new Error("Invalid JSON structure");
  if (!data.universe_metadata) throw new Error("Missing 'universe_metadata' section");
  
  const meta = data.universe_metadata;
  const requiredMeta = ['speed_of_light_kms', 'max_void_hop_distance_km', 'coordinate_scale_unit_km', 'tower_processing_delay_ms', 'fiber_speed_fraction'];
  requiredMeta.forEach(field => {
    if (meta[field] === undefined || typeof meta[field] !== 'number') {
      throw new Error(`Missing or invalid metadata parameter: ${field}`);
    }
  });
  
  if (!Array.isArray(data.nodes) || data.nodes.length < 2) {
    throw new Error("Must specify 'nodes' array with at least 2 planets");
  }
  
  data.nodes.forEach((node, i) => {
    const requiredNodeFields = ['id', 'codex', 'x', 'y', 'radius_km', 'active_towers', 'atmosphere_thickness_km', 'refraction_index'];
    requiredNodeFields.forEach(field => {
      if (node[field] === undefined) {
        throw new Error(`Node [Index ${i}] is missing property: ${field}`);
      }
    });
    if (node.active_towers < 4) {
      throw new Error(`Node [${node.id}] active_towers must be >= 4 (found ${node.active_towers})`);
    }
  });
}

function showIngestionError(msg) {
  const errDiv = document.getElementById('ingestionError');
  errDiv.textContent = msg;
  errDiv.style.display = 'block';
  addLog(msg, "error");
}

// ----------------------------------------------------------------------------
// 4. MATHEMATICS ENGINE (Equations Reference)
// ----------------------------------------------------------------------------

// Formula 1: Void Distance (L)
// Center distance scaled by S, minus both planets' radii and atmosphere thicknesses
function calculateVoidDistance(p1, p2) {
  const scale = STATE.config.universe_metadata.coordinate_scale_unit_km;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  
  const centerDistKm = Math.sqrt(dx * dx + dy * dy) * scale;
  const shell1 = p1.radius_km + p1.atmosphere_thickness_km;
  const shell2 = p2.radius_km + p2.atmosphere_thickness_km;
  
  return centerDistKm - shell1 - shell2;
}

// Formula 2: Void Travel Time (Tv) in ms
// Light transit through atmospheres (refracted) + vacuum distance (speed of light c)
function calculateVoidTravelTime(p1, p2, L) {
  const c = STATE.config.universe_metadata.speed_of_light_kms;
  const refractedPath1 = p1.atmosphere_thickness_km * p1.refraction_index;
  const refractedPath2 = p2.atmosphere_thickness_km * p2.refraction_index;
  
  const totalOpticalPath = refractedPath1 + refractedPath2 + L;
  // (km / km/s) * 1000 => milliseconds
  return (totalOpticalPath / c) * 1000;
}

// Helper: Shortest segment distance along the ring
function calculateArcSegments(N, entryTower, exitTower) {
  if (entryTower === exitTower) return 0;
  const clockwiseSteps = (exitTower - entryTower + N) % N;
  const counterClockwiseSteps = (entryTower - exitTower + N) % N;
  return Math.min(clockwiseSteps, counterClockwiseSteps);
}

// Formula 3: Internal Crust Transit Time (Tp) in ms
// Fiber transit time along arc path (0.67c) + processing delays at hit towers
function calculateInternalTransitTime(planet, entryTower, exitTower) {
  const c = STATE.config.universe_metadata.speed_of_light_kms;
  const f = STATE.config.universe_metadata.fiber_speed_fraction;
  const dt = STATE.config.universe_metadata.tower_processing_delay_ms;
  
  const N = planet.active_towers;
  const r = planet.radius_km;
  
  const s = calculateArcSegments(N, entryTower, exitTower);
  const m = (s === 0) ? 1 : s + 1; // Dedup case: m=1 if same tower
  
  const arcLengthKm = (2 * Math.PI * r * s) / N;
  const fiberSpeed = f * c; // km/s
  
  const fiberTransitMs = (arcLengthKm / fiberSpeed) * 1000;
  const towerDelayMs = m * dt;
  
  return {
    fiberTime: fiberTransitMs,
    towerDelay: towerDelayMs,
    total: fiberTransitMs + towerDelayMs,
    segments: s,
    towersHit: m
  };
}

// Get screen/world coordinate of a tower on a planet
function getTowerCoordinates(planet, towerIdx) {
  const scale = STATE.config.universe_metadata.coordinate_scale_unit_km;
  // Angular positions start at positive y-axis (top) and step clockwise
  const angle = (Math.PI / 2) - (2 * Math.PI * towerIdx / planet.active_towers);
  
  return {
    x: planet.x * scale + Math.cos(angle) * planet.radius_km,
    y: planet.y * scale + Math.sin(angle) * planet.radius_km,
    angle: angle
  };
}

// Line of sight (Min-distance tower pair search)
function findClosestTowerPair(p1, p2) {
  let bestPair = { t1: 0, t2: 0, distance: Infinity };
  
  for (let i = 0; i < p1.active_towers; i++) {
    const coord1 = getTowerCoordinates(p1, i);
    for (let j = 0; j < p2.active_towers; j++) {
      const coord2 = getTowerCoordinates(p2, j);
      
      const dx = coord2.x - coord1.x;
      const dy = coord2.y - coord1.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      
      if (d < bestPair.distance) {
        bestPair = { t1: i, t2: j, distance: d };
      }
    }
  }
  return bestPair;
}

// ----------------------------------------------------------------------------
// 5. EDGE-GRAPH DIJKSTRA PATHFINDER (Routing engine)
// ----------------------------------------------------------------------------
// To model the fact that internal transit cost on planet U depends on
// the entry link (prev -> U) and the exit link (U -> next), we run
// Dijkstra on the EDGE-GRAPH. A node in this search graph represents a
// physical directed link: (fromPlanet -> toPlanet).
function runEdgeGraphDijkstra(originId, destId) {
  const alive = Object.keys(STATE.nodes).filter(id => !STATE.deadNodes.has(id));
  if (!alive.includes(originId) || !alive.includes(destId)) return null;
  
  const Lmax = STATE.config.universe_metadata.max_void_hop_distance_km;
  const dt = STATE.config.universe_metadata.tower_processing_delay_ms;
  
  // Edge list creation
  const activeLinks = [];
  for (let i = 0; i < alive.length; i++) {
    for (let j = 0; j < alive.length; j++) {
      if (i === j) continue;
      const u = STATE.nodes[alive[i]];
      const v = STATE.nodes[alive[j]];
      const L = calculateVoidDistance(u, v);
      if (L > 0 && L <= Lmax) {
        activeLinks.push({
          id: `${u.id}->${v.id}`,
          from: u.id,
          to: v.id,
          distance: L,
          Tv: calculateVoidTravelTime(u, v, L)
        });
      }
    }
  }
  
  // Standard Dijkstra initialization
  const dist = {};
  const prev = {};
  const unvisited = new Set();
  
  activeLinks.forEach(link => {
    dist[link.id] = Infinity;
    unvisited.add(link.id);
  });
  
  // Virtual start: links originating at 'originId'
  const startLinks = activeLinks.filter(l => l.from === originId);
  startLinks.forEach(link => {
    // Initial cost: Origin tower processing delay (7ms) + void travel time
    dist[link.id] = dt + link.Tv;
    prev[link.id] = null;
  });
  
  while (unvisited.size > 0) {
    // Extract min distance state
    let currLinkId = null;
    unvisited.forEach(linkId => {
      if (currLinkId === null || dist[linkId] < dist[currLinkId]) {
        currLinkId = linkId;
      }
    });
    
    if (currLinkId === null || dist[currLinkId] === Infinity) break;
    unvisited.delete(currLinkId);
    
    const currLink = activeLinks.find(l => l.id === currLinkId);
    
    // Check if destination is reached
    if (currLink.to === destId) {
      // Reconstruct Path
      const edgePath = [];
      let trace = currLinkId;
      while (trace) {
        edgePath.unshift(trace);
        trace = prev[trace];
      }
      
      const planetPath = [originId];
      edgePath.forEach(eid => {
        const link = activeLinks.find(l => l.id === eid);
        planetPath.push(link.to);
      });
      
      const totalLatency = dist[currLinkId] + dt; // Plus destination receiving tower processing
      return { path: planetPath, latency: totalLatency };
    }
    
    // Find next hop transitions (currLink.to -> next.to)
    const nextHops = activeLinks.filter(l => l.from === currLink.to);
    nextHops.forEach(nextLink => {
      if (!unvisited.has(nextLink.id)) return;
      
      // Calculate exact internal transit delay through relay node (currLink.to)
      const relayNode = STATE.nodes[currLink.to];
      
      // Entry tower comes from previous hop link
      const pairIn = findClosestTowerPair(STATE.nodes[currLink.from], relayNode);
      const entryTower = pairIn.t2;
      
      // Exit tower goes to next hop link
      const pairOut = findClosestTowerPair(relayNode, STATE.nodes[nextLink.to]);
      const exitTower = pairOut.t1;
      
      const internalTp = calculateInternalTransitTime(relayNode, entryTower, exitTower);
      
      // Transition Cost: relay internal processing + next void travel
      const transitionCost = internalTp.total + nextLink.Tv;
      const alt = dist[currLinkId] + transitionCost;
      
      if (alt < dist[nextLink.id]) {
        dist[nextLink.id] = alt;
        prev[nextLink.id] = currLinkId;
      }
    });
  }
  
  return null;
}

// ----------------------------------------------------------------------------
// 6. BASE ARITHMETIC & SERIALIZATION ENGINE (Milestone M2)
// ----------------------------------------------------------------------------

// Convert integer to string in a given numeric base (codex)
function integerToBaseString(n, base) {
  const charset = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (n === 0) return '0';
  let result = '';
  let num = n;
  while (num > 0) {
    result = charset[num % base] + result;
    num = Math.floor(num / base);
  }
  return result;
}

// Encode byte array to array of base-B strings
function encodePayload(asciiBytes, base) {
  return asciiBytes.map(byte => integerToBaseString(byte, base));
}

// Serialize base-B tokens into custom binary bits based on bits per digit
function serializeToBinary(encodedArr, base) {
  // Bits needed to represent a single digit in base B
  const bitsPerDigit = Math.ceil(Math.log2(base));
  
  let stream = '';
  encodedArr.forEach(word => {
    let wordStream = '';
    for (let char of word) {
      const val = parseInt(char, base);
      const bin = val.toString(2).padStart(bitsPerDigit, '0');
      wordStream += bin;
    }
    stream += wordStream + ' ';
  });
  return stream.trim();
}

// Decodes base-B back to ASCII decimal
function decodeBasePayload(encodedArr, base) {
  return encodedArr.map(word => {
    let dec = 0;
    for (let char of word) {
      const charVal = parseInt(char, base);
      dec = dec * base + charVal;
    }
    return dec;
  });
}

// Convert ASCII decimal array back to text string
function asciiBytesToText(bytes) {
  return bytes.map(b => String.fromCharCode(b)).join('');
}

// ----------------------------------------------------------------------------
// 7. PAC TRANSMISSION & TELEMENTRY REPORTING (Milestone M2 & M3)
// ----------------------------------------------------------------------------
function transmitPacket() {
  const origin = document.getElementById('originSelect').value;
  const dest = document.getElementById('destSelect').value;
  const rawText = document.getElementById('msgPayload').value;
  
  if (!rawText.trim()) {
    addLog("Cannot transmit empty payload.", "warning");
    return;
  }
  if (origin === dest) {
    addLog("Origin and Destination are identical. Short circuit detected.", "warning");
    return;
  }
  
  addLog(`Transmission protocol triggered: ${origin} → ${dest}`, "info");
  addLog(`Raw Payload text: "${rawText}"`, "info");
  
  const routeResult = runEdgeGraphDijkstra(origin, dest);
  if (!routeResult) {
    addLog(`NO VIABLE PATH FOUND: Destination unreachable or void gaps exceed Lmax. Transmission aborted.`, "error");
    renderHopEmptyState("Route Undeliverable. Void link limits exceeded.");
    renderLatencyEmptyState("Route Undeliverable.");
    return;
  }
  
  const path = routeResult.path;
  const totalMs = routeResult.latency;
  
  // Detailed hop log mapping
  const asciiBytes = [...rawText].map(c => c.charCodeAt(0));
  const hops = [];
  
  let accumulatedFiber = 0;
  let accumulatedTower = 0;
  let accumulatedAtm = 0;
  let accumulatedVoid = 0;
  
  const dt = STATE.config.universe_metadata.tower_processing_delay_ms;
  
  for (let i = 0; i < path.length; i++) {
    const currId = path[i];
    const node = STATE.nodes[currId];
    
    let entryT = 0;
    let exitT = 0;
    
    // Find entry tower
    if (i > 0) {
      const prevNode = STATE.nodes[path[i-1]];
      entryT = findClosestTowerPair(prevNode, node).t2;
    }
    
    // Find exit tower
    if (i < path.length - 1) {
      const nextNode = STATE.nodes[path[i+1]];
      exitT = findClosestTowerPair(node, nextNode).t1;
    }
    
    // Set matching towers for origin/dest
    if (i === 0) entryT = exitT;
    if (i === path.length - 1) exitT = entryT;
    
    const transitInfo = calculateInternalTransitTime(node, entryT, exitT);
    accumulatedFiber += transitInfo.fiberTime;
    accumulatedTower += transitInfo.towerDelay;
    
    // Base conversion
    const activeCodex = node.codex;
    // The payload arrives encoded in this planet's codex, from the sender
    const rxCodex = (i === 0) ? activeCodex : STATE.nodes[path[i-1]].codex;
    const payloadEncodedInCurrent = encodePayload(asciiBytes, activeCodex);
    
    let nextVoidInfo = null;
    if (i < path.length - 1) {
      const nextNode = STATE.nodes[path[i+1]];
      const dist = calculateVoidDistance(node, nextNode);
      const tv = calculateVoidTravelTime(node, nextNode, dist);
      
      const speedOfLight = STATE.config.universe_metadata.speed_of_light_kms;
      const atmMs = ((node.atmosphere_thickness_km * node.refraction_index) + 
                     (nextNode.atmosphere_thickness_km * nextNode.refraction_index)) / speedOfLight * 1000;
      
      accumulatedAtm += atmMs;
      accumulatedVoid += (dist / speedOfLight) * 1000;
      
      nextVoidInfo = {
        to: nextNode.id,
        distanceKm: dist,
        Tv: tv,
        atmDelayMs: atmMs
      };
    }
    
    // Formulate structured packet schema (guidelines section 7)
    hops.push({
      planet_id: currId,
      codex: activeCodex,
      entry_tower: entryT,
      exit_tower: exitT,
      internal: transitInfo,
      payload: payloadEncodedInCurrent, // converted payload shown at each node
      void_next: nextVoidInfo
    });
    
    if (i > 0) {
      addLog(`[Hop ${i}] Relay ${currId} processed base conversions to Codex Base-${activeCodex}`, "hop");
    }
  }
  
  STATE.lastResult = {
    origin: origin,
    destination: dest,
    rawText: rawText,
    asciiBytes: asciiBytes,
    path: path,
    hops: hops,
    totalLatencyMs: totalMs,
    metrics: {
      fiber: accumulatedFiber,
      towers: accumulatedTower,
      atmosphere: accumulatedAtm,
      void: accumulatedVoid
    }
  };
  
  addLog(`✅ Telemetry confirmed: Packet delivered. Total Latency: ${totalMs.toFixed(3)} ms`, "success");
  
  // Render views
  renderLatencyBreakdown();
  renderHopTimeline();
  animatePacketPath(path);
  
  // Switch tab
  switchActiveTab('latency');
}

// ----------------------------------------------------------------------------
// 8. CANVAS RENDERER & INTERACTIVE GRAPHS (WOW Factor Visuals)
// ----------------------------------------------------------------------------
let canvas, ctx, starCanvas, starCtx;

function setupCanvas() {
  canvas = document.getElementById('universeCanvas');
  ctx = canvas.getContext('2d');
  starCanvas = document.getElementById('starfield');
  starCtx = starCanvas.getContext('2d');
  
  resizeCanvas();
  
  window.removeEventListener('resize', resizeCanvas);
  window.addEventListener('resize', () => {
    resizeCanvas();
    drawStarfield();
    drawUniverse();
  });
}

function resizeCanvas() {
  const container = canvas.parentElement;
  canvas.width = container.clientWidth;
  canvas.height = container.clientHeight;
  starCanvas.width = container.clientWidth;
  starCanvas.height = container.clientHeight;
}

function drawStarfield() {
  starCtx.clearRect(0, 0, starCanvas.width, starCanvas.height);
  const starCount = 150;
  starCtx.fillStyle = '#ffffff';
  for (let i = 0; i < starCount; i++) {
    const x = Math.random() * starCanvas.width;
    const y = Math.random() * starCanvas.height;
    const r = Math.random() * 1.2;
    const alpha = Math.random() * 0.7 + 0.3;
    starCtx.beginPath();
    starCtx.arc(x, y, r, 0, Math.PI * 2);
    starCtx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    starCtx.fill();
  }
}

// Scale and auto-fit all nodes within the canvas boundaries
function resetView() {
  const nodesArr = Object.values(STATE.nodes);
  if (nodesArr.length === 0) return;
  
  const xs = nodesArr.map(n => n.x);
  const ys = nodesArr.map(n => n.y);
  
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  
  const worldWidth = maxX - minX || 1;
  const worldHeight = maxY - minY || 1;
  
  const paddingFactor = 0.65;
  const scaleX = (canvas.width * paddingFactor) / worldWidth;
  const scaleY = (canvas.height * paddingFactor) / worldHeight;
  
  STATE.view.scale = Math.min(scaleX, scaleY, 1.2); // Cap zoom scaling
  
  const worldCenterX = (minX + maxX) / 2;
  const worldCenterY = (minY + maxY) / 2;
  
  STATE.view.offsetX = canvas.width / 2 - worldCenterX * STATE.view.scale;
  STATE.view.offsetY = canvas.height / 2 - worldCenterY * STATE.view.scale;
}

// Convert world space coordinates to screen canvas pixels
function worldToScreen(wx, wy) {
  return {
    x: wx * STATE.view.scale + STATE.view.offsetX,
    y: wy * STATE.view.scale + STATE.view.offsetY
  };
}

// Convert screen canvas pixels back to world space coordinates
function screenToWorld(sx, sy) {
  return {
    x: (sx - STATE.view.offsetX) / STATE.view.scale,
    y: (sy - STATE.view.offsetY) / STATE.view.scale
  };
}

// Main Draw Loop
function drawUniverse() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  const scale = STATE.config ? STATE.config.universe_metadata.coordinate_scale_unit_km : 1;
  
  // A. Draw Grid (Telemetry overlay)
  if (STATE.showGrid) {
    drawCanvasGrid();
  }
  
  if (!STATE.config) return;
  
  // B. Draw reachable link lasers (background connections)
  const aliveIds = Object.keys(STATE.nodes).filter(id => !STATE.deadNodes.has(id));
  const Lmax = STATE.config.universe_metadata.max_void_hop_distance_km;
  
  ctx.save();
  for (let i = 0; i < aliveIds.length; i++) {
    for (let j = i + 1; j < aliveIds.length; j++) {
      const u = STATE.nodes[aliveIds[i]];
      const v = STATE.nodes[aliveIds[j]];
      const dist = calculateVoidDistance(u, v);
      
      if (dist > 0 && dist <= Lmax) {
        const uPos = worldToScreen(u.x, u.y);
        const vPos = worldToScreen(v.x, v.y);
        
        ctx.beginPath();
        ctx.moveTo(uPos.x, uPos.y);
        ctx.lineTo(vPos.x, vPos.y);
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.08)';
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 10]);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
  
  // C. Draw highlighted transmission path
  if (STATE.lastResult && STATE.lastResult.path) {
    ctx.save();
    const path = STATE.lastResult.path;
    for (let i = 0; i < path.length - 1; i++) {
      const u = STATE.nodes[path[i]];
      const v = STATE.nodes[path[i+1]];
      
      const pair = findClosestTowerPair(u, v);
      const uCoord = worldToScreen(u.x + (Math.cos(getTowerCoordinates(u, pair.t1).angle) * u.radius_km)/scale, u.y + (Math.sin(getTowerCoordinates(u, pair.t1).angle) * u.radius_km)/scale);
      const vCoord = worldToScreen(v.x + (Math.cos(getTowerCoordinates(v, pair.t2).angle) * v.radius_km)/scale, v.y + (Math.sin(getTowerCoordinates(v, pair.t2).angle) * v.radius_km)/scale);
      
      // Beaming Laser light line
      ctx.shadowColor = '#0ea5e9';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(uCoord.x, uCoord.y);
      ctx.lineTo(vCoord.x, vCoord.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  
  // D. Draw Planetary Nodes
  Object.values(STATE.nodes).forEach(planet => {
    drawPlanetNode(planet);
  });
  
  // E. Draw animated packets
  drawAnimatedPackets();
}

function drawCanvasGrid() {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
  ctx.lineWidth = 1;
  
  const gridSize = 100 * STATE.view.scale;
  const startX = STATE.view.offsetX % gridSize;
  const startY = STATE.view.offsetY % gridSize;
  
  // Vertical
  for (let x = startX; x < canvas.width; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  
  // Horizontal
  for (let y = startY; y < canvas.height; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlanetNode(p) {
  const screenPos = worldToScreen(p.x, p.y);
  const dead = STATE.deadNodes.has(p.id);
  
  // Radii mapping based on log scaling (for visual representation)
  const displayR = Math.max(12, Math.log(p.radius_km) * 2.8) * STATE.view.scale;
  
  // Planet custom colors
  const colorMap = {
    'Aegis': '#38bdf8',
    'Boreas': '#f87171',
    'Dawn': '#fbbf24',
    'Elysium': '#34d399',
    'Fenix': '#fb923c',
    'Caelum': '#a78bfa'
  };
  const planetColor = colorMap[p.id] || '#cbd5e1';
  
  ctx.save();
  
  // 1. Draw Atmospheric Glow
  if (!dead) {
    const atmosR = displayR + (p.atmosphere_thickness_km / 12000) * STATE.view.scale * 10;
    const radialGrd = ctx.createRadialGradient(screenPos.x, screenPos.y, displayR, screenPos.x, screenPos.y, atmosR);
    radialGrd.addColorStop(0, hexToRgba(planetColor, 0.25));
    radialGrd.addColorStop(0.5, hexToRgba(planetColor, 0.08));
    radialGrd.addColorStop(1, 'transparent');
    
    ctx.fillStyle = radialGrd;
    ctx.beginPath();
    ctx.arc(screenPos.x, screenPos.y, atmosR, 0, Math.PI * 2);
    ctx.fill();
    
    // Thin outer atmospheric boundary
    ctx.strokeStyle = hexToRgba(planetColor, 0.12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(screenPos.x, screenPos.y, displayR + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  
  // 2. Draw Subsurface Ring Orbit (Dashed)
  ctx.strokeStyle = dead ? 'rgba(239, 68, 68, 0.1)' : hexToRgba(planetColor, 0.4);
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(screenPos.x, screenPos.y, displayR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  
  // 3. Draw Planet Sphere (Radial gradient structure)
  const bodyGrd = ctx.createRadialGradient(screenPos.x - displayR*0.2, screenPos.y - displayR*0.2, displayR*0.1, screenPos.x, screenPos.y, displayR);
  if (dead) {
    bodyGrd.addColorStop(0, '#334155');
    bodyGrd.addColorStop(1, '#0f172a');
  } else {
    bodyGrd.addColorStop(0, lightenHex(planetColor, 35));
    bodyGrd.addColorStop(0.7, planetColor);
    bodyGrd.addColorStop(1, darkenHex(planetColor, 45));
  }
  
  ctx.fillStyle = bodyGrd;
  ctx.beginPath();
  ctx.arc(screenPos.x, screenPos.y, displayR * 0.95, 0, Math.PI * 2);
  ctx.fill();
  
  // Highlight selection ring
  if (STATE.selectedNodeId === p.id) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(screenPos.x, screenPos.y, displayR + 8, 0, Math.PI * 2);
    ctx.stroke();
  }
  
  // 4. Draw Towers as glow markers
  if (!dead) {
    const N = p.active_towers;
    for (let t = 0; t < N; t++) {
      const angle = (Math.PI / 2) - (2 * Math.PI * t / N);
      const tx = screenPos.x + Math.cos(angle) * displayR;
      const ty = screenPos.y - Math.sin(angle) * displayR;
      
      // Small tower pin
      ctx.beginPath();
      ctx.arc(tx, ty, 2.5 * STATE.view.scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 4;
      ctx.fill();
      ctx.shadowBlur = 0;
      
      // Index tag
      if (STATE.view.scale > 0.8) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.font = '8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(t, tx + Math.cos(angle)*6, ty - Math.sin(angle)*6 + 3);
      }
    }
  }
  
  // 5. Text Information labels
  if (STATE.showLabels) {
    ctx.fillStyle = dead ? '#64748b' : '#ffffff';
    ctx.font = `bold ${Math.max(10, 11 * STATE.view.scale)}px 'Inter', sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(p.id, screenPos.x, screenPos.y + displayR + 15);
    
    ctx.fillStyle = dead ? 'rgba(239, 68, 68, 0.6)' : 'rgba(255, 255, 255, 0.4)';
    ctx.font = `${Math.max(8, 9 * STATE.view.scale)}px monospace`;
    ctx.fillText(dead ? 'OFFLINE' : `Base-${p.codex}`, screenPos.x, screenPos.y + displayR + 25);
  }
  
  // 6. Draw Dead cross markup
  if (dead) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(screenPos.x - displayR*0.7, screenPos.y - displayR*0.7);
    ctx.lineTo(screenPos.x + displayR*0.7, screenPos.y + displayR*0.7);
    ctx.moveTo(screenPos.x + displayR*0.7, screenPos.y - displayR*0.7);
    ctx.lineTo(screenPos.x - displayR*0.7, screenPos.y + displayR*0.7);
    ctx.stroke();
  }
  
  ctx.restore();
}

// ----------------------------------------------------------------------------
// 9. ANIMATION RUNTIME (Laser & Fiber movement simulation)
// ----------------------------------------------------------------------------
function animatePacketPath(path) {
  // Cancel existing animation run loop
  if (STATE.animation.isRunning) {
    cancelAnimationFrame(STATE.animation.frameId);
  }
  
  STATE.animation.packets = [];
  let currentDelay = 0;
  
  for (let i = 0; i < path.length - 1; i++) {
    const fromId = path[i];
    const toId = path[i+1];
    
    const pFrom = STATE.nodes[fromId];
    const pTo = STATE.nodes[toId];
    
    const linkPair = findClosestTowerPair(pFrom, pTo);
    
    // A. Void Hop Segment: laser travels between planets
    STATE.animation.packets.push({
      type: 'void',
      from: fromId,
      to: toId,
      towerStart: linkPair.t1,
      towerEnd: linkPair.t2,
      progress: 0,
      duration: 35, // Frames count
      startFrame: currentDelay,
      active: false
    });
    currentDelay += 35;
    
    // B. Internal Crust Fiber Ring Segment (if not destination)
    if (i < path.length - 2) {
      const nextId = path[i+2];
      const pNext = STATE.nodes[nextId];
      
      const entryTower = linkPair.t2;
      const exitTower = findClosestTowerPair(pTo, pNext).t1;
      const steps = calculateArcSegments(pTo.active_towers, entryTower, exitTower);
      const stepsDuration = steps === 0 ? 10 : steps * 15;
      
      STATE.animation.packets.push({
        type: 'fiber',
        planetId: toId,
        entry: entryTower,
        exit: exitTower,
        progress: 0,
        duration: stepsDuration,
        startFrame: currentDelay,
        active: false
      });
      currentDelay += stepsDuration;
    }
  }
  
  let frameCounter = 0;
  STATE.animation.isRunning = true;
  
  function frameLoop() {
    let completed = true;
    
    STATE.animation.packets.forEach(p => {
      if (frameCounter >= p.startFrame) {
        p.active = true;
        p.progress = Math.min(1, p.progress + (1 / p.duration));
      }
      if (p.progress < 1) {
        completed = false;
      }
    });
    
    drawUniverse();
    
    if (!completed && STATE.animation.isRunning) {
      frameCounter++;
      STATE.animation.frameId = requestAnimationFrame(frameLoop);
    } else {
      STATE.animation.isRunning = false;
      // Clear anim overlay
      STATE.animation.packets = [];
      drawUniverse();
    }
  }
  
  frameLoop();
}

function drawAnimatedPackets() {
  const scale = STATE.config ? STATE.config.universe_metadata.coordinate_scale_unit_km : 1;
  
  STATE.animation.packets.forEach(p => {
    if (!p.active || p.progress >= 1) return;
    
    ctx.save();
    
    if (p.type === 'void') {
      const fromNode = STATE.nodes[p.from];
      const toNode = STATE.nodes[p.to];
      
      const fromCoordWorld = getTowerCoordinates(fromNode, p.towerStart);
      const toCoordWorld = getTowerCoordinates(toNode, p.towerEnd);
      
      const fromScreen = worldToScreen(fromCoordWorld.x/scale, fromCoordWorld.y/scale);
      const toScreen = worldToScreen(toCoordWorld.x/scale, toCoordWorld.y/scale);
      
      const px = fromScreen.x + (toScreen.x - fromScreen.x) * p.progress;
      const py = fromScreen.y + (toScreen.y - fromScreen.y) * p.progress;
      
      // Draw Laser Pulse dot
      ctx.shadowColor = '#0ea5e9';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
    } 
    else if (p.type === 'fiber') {
      const planet = STATE.nodes[p.planetId];
      const displayR = Math.max(12, Math.log(planet.radius_km) * 2.8) * STATE.view.scale;
      const planetScreen = worldToScreen(planet.x, planet.y);
      
      const N = planet.active_towers;
      const startAngle = (Math.PI / 2) - (2 * Math.PI * p.entry / N);
      
      const cw = (p.exit - p.entry + N) % N;
      const ccw = (p.entry - p.exit + N) % N;
      
      let angle = startAngle;
      if (cw <= ccw) {
        // Shortest arc is Clockwise direction (decreasing angles in Canvas 2D)
        angle = startAngle - p.progress * ((2 * Math.PI * cw) / N);
      } else {
        // Counter-Clockwise
        angle = startAngle + p.progress * ((2 * Math.PI * ccw) / N);
      }
      
      const px = planetScreen.x + Math.cos(angle) * displayR;
      const py = planetScreen.y - Math.sin(angle) * displayR;
      
      // Draw fiber cable signal pulse
      ctx.shadowColor = '#8b5cf6';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    
    ctx.restore();
  });
}

// ----------------------------------------------------------------------------
// 10. DYNAMIC REROUTING & CHAOS PROTOCOL (Milestone M4)
// ----------------------------------------------------------------------------
function toggleNodeActive(nodeId, event) {
  if (event) event.stopPropagation();
  
  if (STATE.deadNodes.has(nodeId)) {
    STATE.deadNodes.delete(nodeId);
    addLog(`PLANETARY TELEMETRY RESTORED: ${nodeId} is back online.`, "success");
    
    // Flash dynamic class success on the UI element
    const el = document.getElementById(`planet-item-${nodeId}`);
    if (el) {
      el.classList.add('flash-success');
      setTimeout(() => el.classList.remove('flash-success'), 1000);
    }
  } else {
    STATE.deadNodes.add(nodeId);
    addLog(`⚠️ HARDWARE FAULT DETECTED: Planet ${nodeId} is OFFLINE. Ring disconnected.`, "error");
    
    // Dynamic routing failure alert in case active paths were severed
    if (STATE.lastResult && STATE.lastResult.path.includes(nodeId)) {
      addLog(`⚠️ CRITICAL: Active routing path passing through ${nodeId} has been severed. Rerouting required.`, "warning");
    }
  }
  
  renderPlanetList();
  updateSystemStatus();
  drawUniverse();
  
  // If inspector has this planet open, reload details
  if (STATE.selectedNodeId === nodeId) {
    selectPlanetNode(nodeId);
  }
}

function updateSystemStatus() {
  const total = Object.keys(STATE.nodes).length;
  const dead = STATE.deadNodes.size;
  const alive = total - dead;
  
  const statusDot = document.getElementById('systemStatusDot');
  const statusText = document.getElementById('systemStatusText');
  
  document.getElementById('nodeStatusText').textContent = `${alive}/${total} Planets Online`;
  
  if (dead === 0) {
    statusDot.className = "status-dot pulsing";
    statusText.textContent = "ONLINE";
    statusText.style.color = "var(--green)";
  } else if (alive === 0) {
    statusDot.className = "status-dot dead";
    statusText.textContent = "SYSTEM COLLAPSE";
    statusText.style.color = "var(--red)";
  } else {
    statusDot.className = "status-dot degraded";
    statusText.textContent = `DEGRADED (${dead} offline)`;
    statusText.style.color = "var(--orange)";
  }
}

// ----------------------------------------------------------------------------
// 11. UI LAYOUT & PANEL RENDERING ENGINE (Tabs, Lists, Ingestion info)
// ----------------------------------------------------------------------------
function populateUISelects() {
  const originSel = document.getElementById('originSelect');
  const destSel = document.getElementById('destSelect');
  
  originSel.innerHTML = '';
  destSel.innerHTML = '';
  
  const planetIds = Object.keys(STATE.nodes);
  planetIds.forEach((id, index) => {
    const codex = STATE.nodes[id].codex;
    
    const opt1 = document.createElement('option');
    opt1.value = id;
    opt1.textContent = `${id} (Base-${codex})`;
    if (index === 0) opt1.selected = true;
    originSel.appendChild(opt1);
    
    const opt2 = document.createElement('option');
    opt2.value = id;
    opt2.textContent = `${id} (Base-${codex})`;
    if (index === planetIds.length - 1) opt2.selected = true;
    destSel.appendChild(opt2);
  });
}

function renderPlanetList() {
  const listContainer = document.getElementById('planetListContainer');
  listContainer.innerHTML = '';
  
  const colorMap = {
    'Aegis': '#38bdf8',
    'Boreas': '#f87171',
    'Dawn': '#fbbf24',
    'Elysium': '#34d399',
    'Fenix': '#fb923c',
    'Caelum': '#a78bfa'
  };
  
  Object.values(STATE.nodes).forEach(node => {
    const isDead = STATE.deadNodes.has(node.id);
    const isSelected = STATE.selectedNodeId === node.id;
    const color = colorMap[node.id] || '#cbd5e1';
    
    const item = document.createElement('div');
    item.id = `planet-item-${node.id}`;
    item.className = `planet-item${isSelected ? ' selected' : ''}${isDead ? ' dead' : ''}`;
    
    item.innerHTML = `
      <div class="planet-avatar" style="background-color: ${color};">${node.id[0]}</div>
      <div class="planet-details">
        <div class="planet-name-row">
          <span class="planet-name">${node.id}</span>
          <span class="planet-codex-badge">Base-${node.codex}</span>
        </div>
        <div class="planet-stats-row">
          ${node.active_towers} Towers | r: ${node.radius_km.toLocaleString()} km
        </div>
      </div>
      <button class="btn btn-secondary ${isDead ? 'btn-success' : 'btn-danger'}" style="padding:4px 8px; font-size:10px; font-weight:700;">
        ${isDead ? '⚡ Rstr' : '💀 Kill'}
      </button>
    `;
    
    // Bind click events
    item.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') {
        toggleNodeActive(node.id, e);
      } else {
        selectPlanetNode(node.id);
      }
    });
    
    listContainer.appendChild(item);
  });
}

function renderTechnicalConstants() {
  const meta = STATE.config.universe_metadata;
  document.getElementById('constC').textContent = `${meta.speed_of_light_kms.toLocaleString()} km/s`;
  document.getElementById('constF').textContent = `${(meta.fiber_speed_fraction * 100).toFixed(0)}% c (${(meta.fiber_speed_fraction * meta.speed_of_light_kms).toLocaleString()} km/s)`;
  document.getElementById('constDt').textContent = `${meta.tower_processing_delay_ms} ms`;
  document.getElementById('constLmax').textContent = `${(meta.max_void_hop_distance_km / 1000000).toFixed(0)}M km`;
}

function selectPlanetNode(nodeId) {
  STATE.selectedNodeId = nodeId;
  renderPlanetList();
  drawUniverse();
  
  // Show in the Analytics panel under Tech Specs or a dedicated section if loaded
  switchActiveTab('ref');
  
  // We'll update the inspector in the Tech Specs tab statically or dynamically
  addLog(`Inspecting planetary node: ${nodeId}`, "info");
}

function switchActiveTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
  });
  
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.classList.toggle('active', pane.id === `tab-${tabName}`);
  });
}

// Render Latency Tab
function renderLatencyBreakdown() {
  if (!STATE.lastResult) return;
  const res = STATE.lastResult;
  const total = res.totalLatencyMs;
  
  const fiberPct = (res.metrics.fiber / total) * 100;
  const towerPct = (res.metrics.towers / total) * 100;
  const atmPct = (res.metrics.atmosphere / total) * 100;
  const voidPct = (res.metrics.void / total) * 100;
  
  const container = document.getElementById('latencyContainer');
  container.innerHTML = `
    <div class="latency-hero">
      <div class="latency-hero-title">Total Protocol Latency</div>
      <div class="latency-hero-val">${total.toFixed(3)}<span class="latency-hero-unit"> ms</span></div>
      <div style="font-size: 11px; color: var(--text-muted); margin-top: 6px;">
        Path: ${res.path.join(' → ')}
      </div>
    </div>
    
    <div class="latency-chart">
      <!-- Fiber -->
      <div class="chart-bar-group">
        <span class="chart-label">Fiber Link</span>
        <div class="chart-track">
          <div class="chart-bar" style="width: ${fiberPct}%; background-color: var(--accent);"></div>
        </div>
        <span class="chart-value" style="color: var(--accent);">${res.metrics.fiber.toFixed(3)} ms</span>
      </div>
      
      <!-- Towers -->
      <div class="chart-bar-group">
        <span class="chart-label">Towers Processing</span>
        <div class="chart-track">
          <div class="chart-bar" style="width: ${towerPct}%; background-color: var(--gold);"></div>
        </div>
        <span class="chart-value" style="color: var(--gold);">${res.metrics.towers.toFixed(1)} ms</span>
      </div>
      
      <!-- Atmosphere -->
      <div class="chart-bar-group">
        <span class="chart-label">Atmosphere</span>
        <div class="chart-track">
          <div class="chart-bar" style="width: ${atmPct}%; background-color: var(--green);"></div>
        </div>
        <span class="chart-value" style="color: var(--green);">${res.metrics.atmosphere.toFixed(3)} ms</span>
      </div>
      
      <!-- Void -->
      <div class="chart-bar-group">
        <span class="chart-label">Void Space</span>
        <div class="chart-track">
          <div class="chart-bar" style="width: ${voidPct}%; background-color: var(--accent-purple);"></div>
        </div>
        <span class="chart-value" style="color: var(--accent-purple);">${res.metrics.void.toFixed(3)} ms</span>
      </div>
    </div>
    
    <hr style="border: none; border-top: 1px solid var(--border); margin: 20px 0;">
    
    <div class="panel-title" style="margin-bottom: 12px; font-size:10px;">Sub-link Computations</div>
    <div style="display:flex; flex-direction:column; gap: 8px;">
      ${res.hops.map((hop, index) => `
        <div style="background-color: var(--panel-light); border: 1px solid var(--border); border-radius: 6px; padding: 10px;">
          <div style="display:flex; justify-content:space-between; font-weight:700; font-size:11px; margin-bottom: 6px;">
            <span>${index + 1}. ${hop.planet_id} Node</span>
            <span style="color: var(--accent-purple);">Base-${hop.codex}</span>
          </div>
          <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap: 4px; font-size:10px; color: var(--text-muted);">
            <div>Entry Tower: <span style="color:var(--text)">T${hop.entry_tower}</span></div>
            <div>Exit Tower: <span style="color:var(--text)">T${hop.exit_tower}</span></div>
            <div>Fiber Arc Distance: <span style="color:var(--accent)">${hop.internal.segments} segments</span></div>
            <div>Towers Touched: <span style="color:var(--gold)">${hop.internal.towersHit}</span></div>
            <div>Fiber Transit Time: <span>${hop.internal.fiberTime.toFixed(3)} ms</span></div>
            <div>Towers processing: <span>${hop.internal.towerDelay.toFixed(1)} ms</span></div>
          </div>
          
          ${hop.void_next ? `
            <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border); font-size:10px;">
              <span style="color:var(--accent)">Laser beam to ${hop.void_next.to}:</span>
              <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap: 4px; color:var(--text-muted); margin-top:2px;">
                <div>Distance: <span>${hop.void_next.distanceKm.toLocaleString(undefined, {maximumFractionDigits:0})} km</span></div>
                <div>Atmosphere (Refracted): <span>${hop.void_next.atmDelayMs.toFixed(3)} ms</span></div>
                <div style="grid-column: span 2;">Laser Space Flight Time: <span>${(hop.void_next.Tv - hop.void_next.atmDelayMs).toFixed(3)} ms</span></div>
              </div>
            </div>
          ` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

// Render Hop Timeline Tab
function renderHopTimeline() {
  if (!STATE.lastResult) return;
  const res = STATE.lastResult;
  
  const container = document.getElementById('hopPathContainer');
  
  let html = `<div class="hop-timeline">`;
  
  res.hops.forEach((hop, i) => {
    const isOrigin = i === 0;
    const isDest = i === res.hops.length - 1;
    const role = isOrigin ? 'ORIGIN' : (isDest ? 'DESTINATION' : 'RELAY SEGMENT');
    
    // Flat binary representation
    const binaryFlat = serializeToBinary(hop.payload, hop.codex);
    
    // Math Explanation Breakout
    let mathBreakout = "";
    if (i > 0) {
      const prevNode = STATE.nodes[res.path[i-1]];
      const targetB = prevNode.codex;
      
      const charIndex = Math.min(res.asciiBytes.length - 1, 0); // show math for first char as proof
      const asciiVal = res.asciiBytes[charIndex];
      const rep = hop.payload[charIndex];
      
      mathBreakout = `Conversion Detail (Char '${String.fromCharCode(asciiVal)}'):<br>
                      • Decimal ASCII ${asciiVal} translated to Base-${hop.codex} = ${rep}<br>
                      • Formula Check: `;
      
      // Generate standard polynomial proof: 72 = 2 * 25 + 4 * 5 + 2 * 1
      const proofTerms = [];
      let rem = asciiVal;
      let power = rep.length - 1;
      for (let digitChar of rep) {
        const digitVal = parseInt(digitChar, hop.codex);
        const placeVal = Math.pow(hop.codex, power);
        proofTerms.push(`${digitVal} &times; ${placeVal}`);
        power--;
      }
      mathBreakout += `${asciiVal} = ` + proofTerms.join(' + ');
    }
    
    html += `
      <div class="hop-node ${isOrigin ? 'active' : (isDest ? 'active' : 'relay')}">
        <div class="hop-marker"></div>
        <div class="hop-content">
          <div class="hop-header-row">
            <span class="hop-planet-name">${hop.planet_id}</span>
            <span class="hop-type-badge">${role}</span>
          </div>
          
          <div class="hop-details-text">
            Towers Hit: T${hop.entry_tower} → T${hop.exit_tower} | Receiving Codex: Base-${hop.codex}
          </div>
          
          <div class="hop-data-block">
            <div class="hop-data-label">DIALECT PAYLOAD (BASE-${hop.codex})</div>
            [ ${hop.payload.join(' ')} ]
          </div>
          
          <div class="hop-data-block">
            <div class="hop-data-label">SERIALIZED LASER STREAM (BITS)</div>
            <span style="color:var(--text-muted); font-size:9px; word-break:break-all;">${binaryFlat}</span>
          </div>
          
          ${isOrigin ? `
            <div style="font-size:10px; color:var(--text-muted); margin-top:6px;">
              Payload Character ASCII Values:<br>
              [ ${res.asciiBytes.join(', ')} ]
            </div>
          ` : ''}
          
          ${isDest ? `
            <div style="font-size:10px; color:var(--green); font-weight:600; margin-top:6px;">
              ✅ LOCAL CODES DECODED SUCCESS:<br>
              "${res.rawText}"
            </div>
          ` : ''}
          
          ${mathBreakout ? `<div class="hop-math-explanation">${mathBreakout}</div>` : ''}
        </div>
      </div>
    `;
    
    if (hop.void_next) {
      html += `
        <div style="padding:10px 0 10px 30px; font-size:10px; font-family:var(--font-mono); color:var(--text-muted);">
          ⚡ LASER VACUUM TRAVEL: ${hop.void_next.distanceKm.toLocaleString(undefined, {maximumFractionDigits:0})} km | Time: ${hop.void_next.Tv.toFixed(2)} ms
        </div>
      `;
    }
  });
  
  html += `</div>`;
  container.innerHTML = html;
}

function renderHopEmptyState(msg) {
  document.getElementById('hopPathContainer').innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">🛸</div>
      <div>${msg}</div>
    </div>
  `;
}
function renderLatencyEmptyState(msg) {
  document.getElementById('latencyContainer').innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">📡</div>
      <div>${msg}</div>
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 12. EVENT LISTENERS & USER INPUT BINDINGS
// ----------------------------------------------------------------------------
function setupDomEvents() {
  // Transmit Click trigger
  document.getElementById('transmitBtn').addEventListener('click', transmitPacket);
  
  // Tab Switch listener
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      switchActiveTab(btn.getAttribute('data-tab'));
    });
  });
  
  // Clear Logs
  document.getElementById('terminalClear').addEventListener('click', () => {
    document.getElementById('terminalOutput').innerHTML = '';
    addLog("System logs cleared.", "info");
  });
  
  // View Controls
  document.getElementById('resetViewBtn').addEventListener('click', () => {
    resetView();
    drawUniverse();
  });
  
  const lblBtn = document.getElementById('toggleLabelsBtn');
  lblBtn.addEventListener('click', () => {
    STATE.showLabels = !STATE.showLabels;
    lblBtn.classList.toggle('active', STATE.showLabels);
    drawUniverse();
  });
  
  const gridBtn = document.getElementById('toggleGridBtn');
  gridBtn.addEventListener('click', () => {
    STATE.showGrid = !STATE.showGrid;
    gridBtn.classList.toggle('active', STATE.showGrid);
    drawUniverse();
  });
  
  // Configuration File upload handlers
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('configFileInput');
  const bypassBtn = document.getElementById('bypassBtn');
  
  dropZone.addEventListener('click', () => fileInput.click());
  
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleConfigFile(e.target.files[0]);
    }
  });
  
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  
  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
  });
  
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      handleConfigFile(e.dataTransfer.files[0]);
    }
  });
  
  // Bypass with default Zeta-26 configuration (guideline values)
  bypassBtn.addEventListener('click', () => {
    const defaultConfig = {
      "universe_metadata": {
        "system_name": "Zeta-26",
        "speed_of_light_kms": 300000.0,
        "max_void_hop_distance_km": 50000000.0,
        "coordinate_scale_unit_km": 100000.0,
        "tower_processing_delay_ms": 7.0,
        "fiber_speed_fraction": 0.67
      },
      "nodes": [
        { "id": "Aegis",   "codex": 8,  "x": 0.0,   "y": 0.0,   "radius_km": 6371.0,  "active_towers": 8,  "atmosphere_thickness_km": 120.0,  "refraction_index": 1.0003 },
        { "id": "Boreas",  "codex": 5,  "x": 150.0,  "y": 100.0,  "radius_km": 3389.0,  "active_towers": 4,  "atmosphere_thickness_km": 85.0,   "refraction_index": 1.0520 },
        { "id": "Dawn",    "codex": 6,  "x": 350.0,  "y": 50.0,   "radius_km": 1500.0,  "active_towers": 6,  "atmosphere_thickness_km": 30.0,   "refraction_index": 1.0110 },
        { "id": "Elysium", "codex": 10, "x": 300.0,  "y": 350.0,  "radius_km": 6051.0,  "active_towers": 12, "atmosphere_thickness_km": 250.0,  "refraction_index": 1.1850 },
        { "id": "Fenix",   "codex": 16, "x": 500.0,  "y": -100.0, "radius_km": 1200.0,  "active_towers": 4,  "atmosphere_thickness_km": 15.0,   "refraction_index": 1.0050 },
        { "id": "Caelum",  "codex": 14, "x": 650.0,  "y": 200.0,  "radius_km": 58232.0, "active_towers": 16, "atmosphere_thickness_km": 500.0,  "refraction_index": 1.3210 }
      ]
    };
    
    initializeSystem(defaultConfig);
    document.getElementById('ingestionOverlay').style.opacity = '0';
    setTimeout(() => {
      document.getElementById('ingestionOverlay').style.display = 'none';
    }, 250);
  });
}

function handleConfigFile(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      initializeSystem(data);
      document.getElementById('ingestionOverlay').style.opacity = '0';
      setTimeout(() => {
        document.getElementById('ingestionOverlay').style.display = 'none';
      }, 250);
    } catch (err) {
      showIngestionError(`Failed to parse configuration: ${err.message}`);
    }
  };
  reader.readAsText(file);
}

// Interactive Map Drag/Pan & Zoom Mouse Bindings
function setupCanvasEvents() {
  const canv = document.getElementById('universeCanvas');
  const scaleUnit = STATE.config ? STATE.config.universe_metadata.coordinate_scale_unit_km : 1;
  
  canv.addEventListener('mousedown', (e) => {
    STATE.view.isDragging = true;
    STATE.view.dragStart = {
      x: e.clientX - STATE.view.offsetX,
      y: e.clientY - STATE.view.offsetY
    };
  });
  
  canv.addEventListener('mousemove', (e) => {
    const rect = canv.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    
    if (STATE.view.isDragging) {
      STATE.view.offsetX = e.clientX - STATE.view.dragStart.x;
      STATE.view.offsetY = e.clientY - STATE.view.dragStart.y;
      drawUniverse();
    }
    
    // Node hover detection
    let hoveredNode = null;
    const scale = STATE.config ? STATE.config.universe_metadata.coordinate_scale_unit_km : 1;
    
    Object.values(STATE.nodes).forEach(node => {
      const pos = worldToScreen(node.x, node.y);
      const displayR = Math.max(12, Math.log(node.radius_km) * 2.8) * STATE.view.scale;
      
      const dx = mx - pos.x;
      const dy = my - pos.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < displayR + 8) {
        hoveredNode = node;
      }
    });
    
    const tooltip = document.getElementById('canvasTooltip');
    if (hoveredNode) {
      const isDead = STATE.deadNodes.has(hoveredNode.id);
      
      // Find neighbors
      const neighbors = Object.values(STATE.nodes)
        .filter(n => n.id !== hoveredNode.id && !STATE.deadNodes.has(n.id) && !isDead)
        .filter(n => calculateVoidDistance(hoveredNode, n) <= STATE.config.universe_metadata.max_void_hop_distance_km)
        .map(n => n.id);
        
      tooltip.style.display = 'block';
      tooltip.style.left = `${mx + 15}px`;
      tooltip.style.top = `${my - 15}px`;
      tooltip.style.opacity = '1';
      
      tooltip.innerHTML = `
        <div style="font-weight:700; color:var(--accent); font-size:12px; margin-bottom:4px;">
          ${hoveredNode.id}
        </div>
        <div style="color:var(--text-muted); font-size:10px; line-height:1.4;">
          Status: <span style="color:${isDead ? 'var(--red)' : 'var(--green)'}; font-weight:700;">${isDead ? 'OFFLINE' : 'ONLINE'}</span><br>
          Codex Dialect: Base-${hoveredNode.codex}<br>
          Radius: ${hoveredNode.radius_km.toLocaleString()} km<br>
          Towers Ring: ${hoveredNode.active_towers} units<br>
          Refraction n: ${hoveredNode.refraction_index.toFixed(4)}<br>
          <span style="color:var(--accent-purple);">Links: ${neighbors.length > 0 ? neighbors.join(', ') : 'None (Isolated)'}</span>
        </div>
      `;
    } else {
      tooltip.style.opacity = '0';
      setTimeout(() => {
        if (tooltip.style.opacity === '0') tooltip.style.display = 'none';
      }, 100);
    }
  });
  
  canv.addEventListener('mouseup', () => {
    STATE.view.isDragging = false;
  });
  
  canv.addEventListener('mouseleave', () => {
    STATE.view.isDragging = false;
    document.getElementById('canvasTooltip').style.display = 'none';
  });
  
  // Interactive Node clicks
  canv.addEventListener('click', (e) => {
    if (Math.abs(e.movementX) > 2 || Math.abs(e.movementY) > 2) return; // Ignore drag clicks
    
    const rect = canv.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    
    Object.values(STATE.nodes).forEach(node => {
      const pos = worldToScreen(node.x, node.y);
      const displayR = Math.max(12, Math.log(node.radius_km) * 2.8) * STATE.view.scale;
      
      const dx = mx - pos.x;
      const dy = my - pos.y;
      
      if (Math.sqrt(dx * dx + dy * dy) < displayR + 8) {
        selectPlanetNode(node.id);
      }
    });
  });
  
  // Zoom on wheel spin
  canv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    
    const rect = canv.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    
    // Zoom centered on pointer
    STATE.view.offsetX = mx - (mx - STATE.view.offsetX) * zoomFactor;
    STATE.view.offsetY = my - (my - STATE.view.offsetY) * zoomFactor;
    STATE.view.scale *= zoomFactor;
    
    // Cap scale limits
    STATE.view.scale = Math.max(0.15, Math.min(STATE.view.scale, 8));
    
    drawUniverse();
  });
}

// ----------------------------------------------------------------------------
// 13. LOGGING CONSOLE HELPER
// ----------------------------------------------------------------------------
function addLog(msg, type = "info") {
  const consoleOut = document.getElementById('terminalOutput');
  if (!consoleOut) return;
  
  const date = new Date();
  const timestamp = date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }) + `.${String(date.getMilliseconds()).padStart(3, '0')}`;
  
  const entry = document.createElement('div');
  entry.className = `log-line ${type}`;
  entry.innerHTML = `<span class="timestamp">[${timestamp}]</span>${msg}`;
  
  consoleOut.appendChild(entry);
  consoleOut.scrollTop = consoleOut.scrollHeight;
}



// ----------------------------------------------------------------------------
// 14. COLOR UTILITIES
// ----------------------------------------------------------------------------
function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function lightenHex(hex, percent) {
  const num = parseInt(hex.replace("#",""), 16),
        amt = Math.round(2.55 * percent),
        R = (num >> 16) + amt,
        G = (num >> 8 & 0x00FF) + amt,
        B = (num & 0x0000FF) + amt;
  return "#" + (0x1000000 + (R<255?R<0?0:R:255)*0x10000 + (G<255?G<0?0:G:255)*0x100 + (B<255?B<0?0:B:255)).toString(16).slice(1);
}

function darkenHex(hex, percent) {
  const num = parseInt(hex.replace("#",""), 16),
        amt = Math.round(2.55 * percent),
        R = (num >> 16) - amt,
        G = (num >> 8 & 0x00FF) - amt,
        B = (num & 0x0000FF) - amt;
  return "#" + (0x1000000 + (R<255?R<0?0:R:255)*0x10000 + (G<255?G<0?0:G:255)*0x100 + (B<255?B<0?0:B:255)).toString(16).slice(1);
}
