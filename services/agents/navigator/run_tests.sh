#!/usr/bin/env bash
# Offline tests only. No AWS calls, no network, no AgentCore deployment.
set -euo pipefail
cd "$(dirname "$0")"

PYTHON="${PYTHON:-}"
if [[ -z "$PYTHON" ]]; then
  if [[ -x .venv/bin/python ]]; then
    PYTHON=.venv/bin/python
  else
    PYTHON=python3
  fi
fi

exec "$PYTHON" -m unittest discover -s . -p 'test_*.py' -v
