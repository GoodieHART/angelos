# Malachi — Termux Node Agent

A lightweight Python agent that runs on Termux/Android, registers with
Archangelos, polls for feed-fetch tasks, executes HTTP fetches using the
phone's residential IP, and submits results.

## Installation on Termux

```bash
pkg update && pkg install python
pip install requests
```

## Usage

```bash
python agent.py --archangelos=http://<coordinator-ip>:3000 --name=my-phone
```

## Requirements

- Python 3.8+
- `requests` library (only dependency)
