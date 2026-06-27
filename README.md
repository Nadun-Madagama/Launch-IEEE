# 🌌 Zeta-26 · Relic Ring Protocol Command

**Team:** ByteForce  
**Competition:** Launch 26 — IEEE Computer Society, University of Kelaniya  

---

## 📡 Executive Summary

After the Hyper-Flare of 3704 permanently severed the quantum entanglement communication network (Aether-Net) in the Zeta-26 star system, this simulator implements the **Relic Ring Protocol** to reconnect the six isolated planetary nodes. The system models physical fiber rings, processing tower latencies, atmospheric refraction delays, void laser transceivers, data base conversions, and dynamic rerouting during node outages.

This project is built from scratch using a professional, modular three-file architecture, prioritizing mathematical exactness, code readability, and a premium telemetry command dashboard.

---

## 📁 Project Structure

We follow clean software development practices by separating the visual design, semantic layout, and mathematical simulation engine:

*   **[`index.html`](file:///d:/Nadun%20Madagama/Launch/index.html):** Defines the space command console interface, input elements, telemetry logs, and the 2D visualizer layout.
*   **[`styles.css`](file:///d:/Nadun%20Madagama/Launch/styles.css):** Contains the premium UI styling. Uses a deep space obsidian theme, tailored color palettes for each planet, responsive grid layouts, custom scrollbars, and telemetry micro-animations.
*   **[`main.js`](file:///d:/Nadun%20Madagama/Launch/main.js):** The mathematical engine. Implements the edge-graph Dijkstra pathfinder, base encoders/decoders, binary serialization, drag-and-zoom HTML5 Canvas visualizer, and animation timelines.
*   **`universe-config.json`:** The external JSON database mapping planetary parameters and coordinate dimensions.

---

## 🚀 How to Run

1.  **Extract/Clone** this repository.
2.  **Run via Local Server (Recommended):**
    *   Open the folder in VS Code and click **Go Live** (Live Server extension), or
    *   Run `python -m http.server 8000` in the directory, and navigate to `http://localhost:8000`.
    *   *Why?* This allows the browser to dynamically fetch `universe-config.json` without security issues.
3.  **Run via Local File (Fallback):**
    *   Double-click `index.html` to open it in Chrome, Firefox, or Edge.
    *   *Note:* Browser CORS security will prevent direct file fetching. In this case, the **Config Ingestion Wizard** will appear, allowing you to drag-and-drop or select `universe-config.json` manually.

---

## 🛠 Technology Stack

1.  **UI Layout:** HTML5 with semantic nodes for improved accessibility and search engine structure.
2.  **Design System:** Vanilla CSS featuring CSS Custom Variables (`:root`), Flexbox, CSS Grid, and custom keyframe animations.
3.  **Simulation Engine:** ES6+ Vanilla JavaScript. Employs asynchronous fetch interfaces, the File Reader API, and graph-traversal logic.
4.  **Graphics & Rendering:** HTML5 Canvas API (2D context) with custom mouse wheel event listener tracking, mouse-dragging coordinate transforms, and radial glow gradients.

---

## ⚙️ Mathematical Reference & Logic

All latency calculations strictly follow the physical laws specified in the guidelines:

### 1. Void Distance ($L$)
Computes the physical laser beam travel distance between two planet surfaces.
$$L = S \times \sqrt{(x_2 - x_1)^2 + (y_2 - y_1)^2} - (R_1 + h_1) - (R_2 + h_2)$$
*   $S$: `coordinate_scale_unit_km` (converts abstract grid units to kilometers).
*   $R_1, R_2$: `radius_km` of the origin and destination planets.
*   $h_1, h_2$: `atmosphere_thickness_km` of the two planets.

### 2. Void Travel Time ($T_v$)
Calculates the time taken for the laser signal to traverse the vacuum of space plus the refractive atmospheres of both planetary nodes.
$$T_v = \left(\frac{(h_1 \times n_1) + (h_2 \times n_2) + L}{C}\right) \times 1000 \text{ ms}$$
*   $n_1, n_2$: `refraction_index` of the respective planetary atmospheres.
*   $C$: `speed_of_light_kms` (speed of light in vacuum, default $300,000 \text{ km/s}$).

### 3. Crust Fiber Transit Time ($T_p$)
Calculates the propagation delay within a planetary node as the packet transits along the equatorial fiber ring between the receiving tower ($entryTower$) and the sending tower ($exitTower$).
$$T_p = \left(\frac{2\pi r \times s}{N \times f \times C}\right) \times 1000 + m \times \Delta t \text{ ms}$$
*   $r$: `radius_km` of the planet.
*   $N$: `active_towers` (total towers spaced equally on the ring).
*   $s$: Shortest arc segments between the entry and exit towers.
    $$s = \min((exit - entry + N) \pmod N, (entry - exit + N) \pmod N)$$
*   $f$: `fiber_speed_fraction` (propagation speed in fiber relative to $c$, default $0.67$).
*   $m$: Number of distinct towers hit.
    *   *General case:* $m = s + 1$ (the packet is routed sequentially through intermediate towers).
    *   *Deduplication case:* If the entry tower and exit tower are the same ($s = 0$), the packet is processed by only one tower, so $m = 1$ (the tower processing fee is charged only once).
*   $\Delta t$: `tower_processing_delay_ms` (processing overhead per tower, default $7.0 \text{ ms}$).

---

## ⚡ Routing Engine: Edge-Graph Dijkstra

### The Routing Problem
In standard routing problems, Dijkstra's algorithm finds the shortest path by evaluating nodes (planets). However, in the Relic Ring Protocol, the transit cost through a relay planet $U$ depends on:
1.  Which tower the packet enters from (determined by the predecessor node).
2.  Which tower the packet exits to (determined by the successor node).

Because of this link-dependency, a simple planet-based Dijkstra solver cannot compute the exact shortest latency.

### The Solution: Dijkstra on the Line Graph
To solve this with 100% mathematical accuracy, our routing engine transforms the network into a **Line Graph (Edge-Graph)**:
*   **States (Vertices):** Each state in our Dijkstra search queue is a directed link $E = (u \to v)$ representing a valid void hop.
*   **Transition Costs (Edges):** Transitioning from link $E_1 = (prev \to u)$ to link $E_2 = (u \to v)$ incurs an edge cost of:
    $$\text{Cost} = T_{internal\_crust}(u, entryTower(prev \to u), exitTower(u \to v)) + T_{void}(u, v)$$
*   **Execution:** The Dijkstra engine explores these state-space edges. When the target node is extracted, we add the destination tower delay ($7\text{ ms}$) and reconstruct the path, resulting in the mathematically shortest route.

---

## 🔢 Data Dialects & Binary Serialization

To beam payloads across the void, the system performs a multi-phase translation at each hop (Milestone M2):

1.  **Text to ASCII Decimals:** The message payload (e.g., `"H"`) is converted into a decimal byte array (`[72]`).
2.  **Base Codex Conversion:** Before void transmission, the sender encodes the bytes into the next hop's Codex (numeric base).
    *   *Example:* If sending to a Base-5 planet, decimal `72` is converted to string `"242"` in Base-5 ($72 = 2 \times 25 + 4 \times 5 + 2 \times 1$).
3.  **Binary Bitstream Serialization:** The Base-B strings are serialized into a flat binary stream.
    *   To be efficient and rigorous, we calculate $b = \lceil\log_2(B)\rceil$ representing the minimum bits needed for a single digit in base $B$ (e.g., Base-5 uses 3 bits: `0-4` mapped to `000`-`100`).
    *   Each digit character in the string is converted to a $b$-bit binary block.
    *   *Example:* `"242"` in Base-5 uses 3 bits per digit, converting to `010` (digit 2), `100` (digit 4), and `010` (digit 2). The serialized stream is `010100010`.
4.  **Local Decoding:** Upon arrival, the receiving planet decodes the binary blocks back into Base-B tokens, converts them back to ASCII decimals, and reads the text.

---

## ⚙️ Justification of Assumed Constants

The default system constants read from configuration represent realistic network properties:

*   **Speed of Light ($c = 300,000\text{ km/s}$):** The universal physical constant for electromagnetic radiation traveling in a vacuum.
*   **Fiber Speed Fraction ($f = 0.67$):** Glass fibers slow light signals due to their refractive index ($n \approx 1.5$). The propagation speed in subsurface fiber is $v = c / n \approx 0.67c$.
*   **Tower Processing Delay ($\Delta t = 7.0\text{ ms}$):** Incurs from physical processing overhead, electro-optical signal conversion, queuing, and packet header verification at each legacy transceiver tower.
*   **Max Void Hop Distance ($L_{max} = 50,000,000\text{ km}$):** Due to the divergence of laser beams in space and planetary curvature/orbital alignments, physical transceivers cannot reliably maintain connection links beyond 50 million kilometers.
*   **Coordinate Scaling Unit ($S = 100,000\text{ km/unit}$):** Calibrates the coordinates on the universe grid map to represent space distances, matching the scale of planetary orbits.
