# Running Node.js on Termux

Termux brings a Linux environment to Android without root. Here's how to set up Node.js for development on your phone or tablet.

## Installation

Start by updating Termux's package repositories:

```bash
pkg update && pkg upgrade -y
```

Then install Node.js:

```bash
pkg install nodejs
```

This installs a recent LTS version of Node.js compiled for ARM64 or AArch32 depending on your device. Verify it works:

```bash
node --version
npm --version
```

## Setting Up a Project

Once Node.js is installed, you can create and manage projects exactly like on desktop:

```bash
mkdir my-app && cd my-app
npm init -y
npm install express
```

Create a simple server:

```javascript
// server.js
const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => {
  res.send('Hello from Termux!');
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
```

Run it:

```bash
node server.js
```

Your Android device is now a web server. Access it at `http://localhost:3000`.

## Tips for Mobile Development

### Persistent Sessions with `tmux`

Android's process management can kill background apps. Use `tmux` to keep Node.js running:

```bash
pkg install tmux
tmux new -s myserver
node server.js
# Detach with Ctrl+B, D — reattach with tmux attach -t myserver
```

### File Management

Termux can access shared Android storage via `~/storage`. Set up a symlink:

```bash
termux-setup-storage
ln -s ~/storage/shared/Projects ~/projects
```

### Using Modern JavaScript

ES modules work in recent Node.js versions on Termux. Add `"type": "module"` to your `package.json` or use `.mjs` extensions:

```javascript
import fs from 'fs/promises';
const data = await fs.readFile('example.txt', 'utf8');
console.log(data);
```

## Limitations

- **No native modules**: Packages with C++ addons (`bcrypt`, `sharp`) may fail to compile. Look for WASM or JS-only alternatives.
- **Battery and thermal**: Long-running Node processes drain battery faster than expected. Use a charger during extended sessions.
- **Background execution**: Android aggressively kills background processes. Use `termux-wake-lock` to prevent sleep:

```bash
pkg install termux-api
termux-wake-lock
# ... do work ...
termux-wake-unlock
```

## Real-World Use Cases

- **API testing**: Run a mock server for mobile app development
- **Cron tasks**: Use `node-cron` for scheduled jobs (reminders, data sync)
- **Git + Node**: Full git workflow with `pkg install git`, push and pull from your phone
- **Local AI**: Run small LLMs via `llama.cpp` bindings and serve them with Express

Termux turns your Android device into a capable Node.js development environment. It's not a laptop replacement for heavy builds, but for scripting, prototyping, and lightweight servers, it's surprisingly effective.
