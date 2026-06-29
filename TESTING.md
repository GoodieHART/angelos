# Angelos — Testing Guide

> Validate the distributed feed network idea with real users before building more.

## Test Setup Overview

```
┌──────────────────────┐       ┌──────────────────────┐
│   Archangelos        │       │   Malachi (Termux)   │
│   (your laptop/VPS)  │◄──────│   (Android phone)    │
│   Port 3000          │       │                      │
│                      │       │  python agent.py     │
│  node dist/index.js  │       │  --archangelos=      │
│  start               │       │  http://<IP>:3000    │
└──────────────────────┘       └──────────────────────┘
         ▲
         │ curl /feed/hackernews
         │
┌────────┴────────┐
│  RSS Reader      │
│  (consumer)      │
└─────────────────┘
```

## What You Need

### 1. A server running Archangelos (laptop or VPS)

| Requirement | Minimum |
|-------------|---------|
| OS | Linux, macOS |
| Runtime | Node.js 20+ |
| RAM | 256 MB |
| Network | Public IP or LAN accessible to testers |

### 2. An Android phone with Termux

| Requirement | Minimum |
|-------------|---------|
| OS | Android 10+ |
| Termux | Latest from F-Droid (NOT Google Play — it's outdated) |
| RAM | 3 GB+ (for Python + network) |
| Network | WiFi (mobile data is opt-in, not recommended) |
| Battery | Keep plugged in during tests |

### 3. Testers with RSS readers

Any standard RSS reader works:
- **Desktop:** Feedly, Inoreader, NewsBlur, NetNewsWire
- **Mobile:** Feedly, Reeder, Unread
- **CLI:** `curl`, `newsboat`

---

## Step 1: Start the Archangelos Coordinator

```bash
# On your laptop or VPS:
cd angelos
npm run build         # Compile TypeScript
npm start             # Start on port 3000
```

Expected output:
```
[lepton] Server listening on http://0.0.0.0:3000

╔════════════════════════════════════╗
║     Lepton Relay v0.1.0            ║
║     Server running on port 3000     ║
╚════════════════════════════════════╝
```

Verify it's alive:
```bash
curl http://localhost:3000/health
# → {"status":"ok","uptime":2.8,"totalServes":0,"totalEarnings":"0"}
```

### If running on a VPS

Make sure port 3000 is open in your firewall:
```bash
# For ufw:
ufw allow 3000/tcp

# For iptables:
iptables -A INPUT -p tcp --dport 3000 -j ACCEPT
```

Expose the server to the internet. The URL testers will use is:
```
http://<YOUR_PUBLIC_IP>:3000
```

---

## Step 2: Start a Malachi Node (Termux Phone)

### On your Android phone with Termux:

```bash
# 1. Install Python
pkg update && pkg install python

# 2. Install the requests library
pip install requests

# 3. Transfer agent.py to the phone
#    Options: scp, termux-setup-storage + USB, or paste via nano

# 4. Determine the coordinators IP address
#    - Same WiFi: use the laptop's LAN IP (e.g. 192.168.1.100)
#    - VPS: use the public IP

# 5. Run the agent
python agent.py --archangelos=http://192.168.1.100:3000 --name=pixel-6
```

Expected output:
```
[MALACHI] Registered as pixel-6 — IP: <phone's public IP>
[MALACHI] No tasks — sleeping 30s
```

### Verify the phone is registered

From your laptop:
```bash
curl http://localhost:3000/angelos/status
# → {"nodes_online":1,"tasks_pending":0,"tasks_completed":0,"total_wages_paid":"0"}
```

---

## Step 3: Request a Feed

```bash
# From any machine (or the phone itself):
curl -v http://localhost:3000/feed/hackernews
```

**First hit — feed is not cached yet:**
```json
HTTP/1.1 202 Accepted
{"status":"pending","task_id":"mqyjc53j-99ebvw2c","message":"Feed fetch queued — check back shortly"}
```

This means:
- Archangelos created a fetch task and placed it in the queue
- The Malachi phone will pick it up on its next poll (within 30 seconds)
- The phone will fetch Hacker News data from its residential IP

**The Malachi phone logs:**
```
[MALACHI] Got task: https://hacker-news.firebaseio.com/v0/topstories.json
[MALACHI] Fetched https://hacker-news.firebaseio.com/v0/topstories.json — 200 in 1.2s
[MALACHI] No tasks — sleeping 30s
```

### Check the cache filled:

```bash
# Wait ~5 seconds, then hit again:
curl http://localhost:3000/feed/hackernews
```

Expected output: **RSS XML** with 30 items:
```xml
<?xml version='1.0' encoding='utf-8'?>
<rss version="2.0">
  <channel>
    <title>Hacker News Top Stories</title>
    ...
    <item>
      <title>Actual HN story title</title>
      <link>https://...</link>
      <guid isPermaLink="false">48709670</guid>
      <pubDate>...</pubDate>
    </item>
    ... (30 items)
  </channel>
</rss>
```

### Verify the task completed:
```bash
curl http://localhost:3000/angelos/status
# → {"nodes_online":1,"tasks_pending":0,"tasks_completed":1,"total_wages_paid":"0"}
```

---

## Step 4: Add the Feed to an RSS Reader

Give testers this URL:
```
http://<YOUR_PUBLIC_IP>:3000/feed/hackernews
```

They add it to Feedly, Inoreader, or any RSS reader like any other RSS feed.
Archangelos auto-refreshes the cache every 5 minutes. The phone fetches fresh data each time.

---

## For a Multi-Phone Test

Start multiple phones, each running the agent:

```bash
# Phone 1
python agent.py --archangelos=http://192.168.1.100:3000 --name=pixel-6

# Phone 2
python agent.py --archangelos=http://192.168.1.100:3000 --name=oneplus-9

# Phone 3
python agent.py --archangelos=http://192.168.1.100:3000 --name=galaxy-s24
```

The coordinator distributes tasks across available phones. Check:
```bash
curl http://localhost:3000/angelos/status
# → {"nodes_online":3,"tasks_pending":0,"tasks_completed":5}
```

---

## What to Test / Hypotheses to Validate

| Hypothesis | How to test | Success signal |
|------------|-------------|----------------|
| **Phones can run the agent for hours** | Leave agent running on phone for 4+ hours | Agent stays alive, no crash, continues polling |
| **Residential IP works where datacenter IPs get blocked** | Compare: fetch HN from phone vs from VPS | Phone gets 200, VPS may get rate-limited on other sites |
| **Multiple phones distribute load** | Run 2-3 phones, hit feed 20 times | Tasks distributed across all phones evenly |
| **5-min cache serves readers fast** | Time feed request after cache is warm | Response under 50ms (cache hit vs ~2s cache miss) |
| **RSS reader compatibility** | Add feed URL to Feedly, Inoreader, NetNewsWire | Feed parses correctly, items display with titles + links |
| **Phone battery impact** | Run agent for 1 hour on battery, measure drain | Drain < 5% per hour (agent is lightweight) |

---

## Known Limitations (current prototype)

| Limitation | Impact | When it'll be fixed |
|------------|--------|---------------------|
| **No dashboard UI** | Testers see RSS XML, not a nice interface | Task 9 (Chorus) |
| **No x402 on feeds** | Feed is free — no nanopayment validation | Task 5 |
| **No wage tracking** | Phones earn $0 — no motivation to run | Task 6 |
| **No phone-state tiers** | Phone polls every 30s regardless of battery | Task 7 |
| **Only Hacker News** | Single feed — not a real RSSHub replacement | More tidings (post-hackathon) |
| **No dynamic pricing** | Feed always costs $0.001, no demand adjustment | Task 8 |
| **No commit yet** | Changes are unstaged — not safe to push | Run `git add && git commit` |
| **No JS rendering** | Only simple HTTP fetches (no Puppeteer) | Post-hackathon |
| **Process killer risk** | Android may kill the Termux process | Survives by being task-based (auto-reassign) |

---

## Quick Reference — All Endpoints

| Endpoint | Method | Purpose | Test command |
|----------|--------|---------|-------------|
| `/health` | GET | Server status | `curl localhost:3000/health` |
| `/angelos/register` | POST | Register a Malachi node | `curl -X POST -d '{"node_id":"test","ip":"1.2.3.4","capabilities":["simple_http"]}' localhost:3000/angelos/register` |
| `/angelos/task` | GET | Poll for work | `curl "localhost:3000/angelos/task?node_id=test"` |
| `/angelos/result` | POST | Submit fetch result | `curl -X POST -d '{"task_id":"xxx","raw_data":"...","status_code":200,"fetch_time_ms":1200}' localhost:3000/angelos/result` |
| `/angelos/status` | GET | Network summary | `curl localhost:3000/angelos/status` |
| `/feed/hackernews` | GET | Get RSS feed | `curl localhost:3000/feed/hackernews` |
| `/api/content` | GET | List content catalog | `curl localhost:3000/api/content` |
| `/api/stats` | GET | Payment/serve stats | `curl localhost:3000/api/stats` |
| `/api/events/payments` | GET | SSE payment stream | `curl localhost:3000/api/events/payments` |
| `/content/:id` | GET | Pay-per-view content | `curl localhost:3000/content/what-is-nanopayment` |
