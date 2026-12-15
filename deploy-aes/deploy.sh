#!/bin/bash
# AES deploy / update. Run on the server from ~/crm-aes-stack/deploy-aes (the GitHub Action does this).
# Migrations run when the app container starts. The one-time job loader
# (node dist/scripts/historyToPipeline.js) is NOT run here; see README.md.
set -e

echo "==> Pulling latest code (deploy/aes)..."
git pull origin deploy/aes

echo "==> Checking data disk..."
findmnt /mnt/disks/data

echo "==> Building and starting (waits until both containers are healthy)..."
docker compose up -d --build --wait --wait-timeout 180

echo "==> Status..."
docker compose ps
docker compose logs --tail=30 crm-aes-app

# No nginx reload: the AES server block looks the container up on every request,
# so a recreated container is found without touching the shared nginx.
echo "==> AES deploy complete: https://aes.crmstack.site"
