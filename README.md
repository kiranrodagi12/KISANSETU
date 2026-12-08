#TO OPEN THE LINK THE ID AND PASSWORDS :
1. Farmer – Ramesh Patil
- Login ID: FARMER001
- PIN: Farmer@123
  
  2. Depot Officer – Suresh Deshmukh
- Login ID: OFFICER001
- PIN: Officer@123
  
  3. B2B Buyer – AgroFoods Logistics Ltd
- Login ID: BUYER001
- Password: Buyer@123




# KisanSetu Pro — Unified Smart Agricultural Hub
### Full-Stack Architecture & Production Blueprint

---

## 1. Project Directory & Components

All application files are located in your scratch directory at:  
`C:\Users\hp\.gemini\antigravity\scratch\kisansetu-pro\`

```
kisansetu-pro/
├── index.html       # Frontend UI (Farmer, Depot Officer, B2B Buyer Portals)
├── server.js        # Backend API Server (Node.js REST + Real-time SSE)
├── database.js      # Database Controller & Query Layer
├── database.json    # File-backed JSON Database (ACID, Schema-Enforced)
├── manifest.json    # PWA Configuration (Installable on Android / iOS / Desktop)
├── sw.js            # Offline Service Worker (Offline Cache & Sync)
└── package.json     # Project Metadata & Start Scripts
```

---

## 2. Architecture Overview: Frontend, Backend & Database

### A. Frontend (Client Tier)
- **UI Framework**: Responsive, clean HTML5 + Tailwind CSS + Lucide Icons.
- **Portals**:
  1. **Farmer Portal**: Live queue tokens, voice announcements ("बोलून दाखवा"), live MSP vs. Open Market price comparator, signed QR gate pass, 3-step PFMS Direct Bank Transfer status, and moisture dispute appeals.
  2. **Depot Officer Terminal**: Optical camera QR scanner, 1-click AI grain quality photo assay, IoT scale and moisture meter synchronization, arrival roster, and mandi cluster congestion rerouting.
  3. **B2B Buyer Marketplace**: Spot and pre-harvest crop listings, certified FSSAI lab quality badges, 3-tier smart contract escrow tracking, and reefer transit telemetry.
- **Hybrid Networking**: Automatically detects whether the backend server is running (`http://localhost:3000`). If online, it synchronizes with the server; if offline, it functions seamlessly with browser cache (`localStorage` + `IndexedDB`).

### B. Backend API Server (`server.js`)
- **Technology**: Native Node.js HTTP & Crypto engine (zero heavy external dependencies).
- **Core Capabilities**:
  - `GET /api/state`: Fetches the global state across farmers, queue, depots, and marketplace.
  - `POST /api/auth/login`: Authenticates roles (Farmer, Depot Officer, B2B Buyer).
  - `POST /api/procurement/stage`: Advances or steps back queue items through the official 7-stage state machine.
  - `POST /api/procurement/telemetry`: Records digital weighbridge and moisture probe data.
  - `POST /api/procurement/sign-pass`: Issues tamper-proof HMAC-SHA256 signed digital gate passes.
  - `POST /api/b2b/bid`: Real-time commercial bidding on marketplace lots.
  - `POST /api/dispute`: Logs formal farmer appeals with the District Mandi Secretary.
  - `GET /api/stream`: **Server-Sent Events (SSE)** endpoint enabling instant multi-device live sync.

### C. Database Tier (`database.js` & `database.json`)
- **Storage Model**: File-backed ACID store with JSON schema persistence.
- **Primary Tables**:
  - `farmers`: Registered PM-KISAN IDs, verified land parcels (AgriStack Survey #142/B), statutory quota balances, and Aadhaar-linked bank accounts.
  - `depot_officers`: Mandi station terminal codes, staff IDs, and security keys.
  - `b2b_buyers`: Trade names, GSTIN registrations, and credit ratings.
  - `procurement_queue`: Live cart tokens, crop varieties, moisture readings, gross/tare/net weights, MSP payouts, and PFMS transaction references.
  - `b2b_listings`: Commercial crop volumes, base asks, active highest bids, and escrow states.
  - `audit_logs`: Append-only security event trail.
  - `disputes`: Formal quality dispute claims.

---

## 3. How to Run the Full-Stack Application

### Option 1: Direct In-Browser (Instant Offline PWA)
You can directly open `index.html` in your web browser:  
`C:\Users\hp\.gemini\antigravity\scratch\kisansetu-pro\index.html`

### Option 2: Full-Stack Mode with Live Backend Server & Database
Open a terminal in the folder and run:
```bash
cd "C:\Users\hp\.gemini\antigravity\scratch\kisansetu-pro"
node server.js
```
Then open your browser to:  
`http://localhost:3000`

---

## 4. The 5 Most Important Factors for Real-World Success

1. **Extreme Simplicity for Farmers**: Voice-first announcements and clear color cues ensure non-literate farmers can use it effortlessly.
2. **Offline-First Resilience**: Mandis often suffer network blackouts. The app allows gate officers to scan passes and record weights completely offline.
3. **Anti-Corruption & Trust**: HMAC-signed QR passes and optical AI grain grading remove human bribery and arbitrary rejection disputes.
4. **Direct Bank Transfer (DBT) Visibility**: The 3-tier tracker gives farmers certainty on when funds land in their Aadhaar-linked bank account.
5. **Strict Channel Isolation**: Government MSP operations remain legally and financially separated from private B2B commercial trading.
