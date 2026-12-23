#!/bin/sh
# Looks up known holes in the packages of pnpm-lock.yaml. Installs and runs nothing.
# In a folder with only these two files, because pnpm would run a .pnpmfile.cjs of the ticket.
mkdir -p /tmp/audit && cd /tmp/audit || exit 1
cp /workspace/package.json /workspace/pnpm-lock.yaml . || exit 1
pnpm audit --json >/output/audit.json 2>/output/audit.err
# pnpm also ends with an error when it finds something, so look at the report itself.
if node -e 'process.exit(JSON.parse(require("node:fs").readFileSync("/output/audit.json", "utf8")).metadata ? 0 : 1)' 2>/dev/null; then
  echo "pnpm audit: ran" >>/output/status.txt
fi
