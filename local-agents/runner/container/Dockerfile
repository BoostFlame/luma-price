# The box agents and checks run in. It holds tools only: no project code, no keys.
# Pinned versions: change them in a PR, so an update is always a decision.
FROM node:22.24.0-bookworm-slim

ARG CLAUDE_CODE_VERSION=2.1.355
ARG PNPM_VERSION=10.28.0
# Must match @playwright/test in pnpm-lock.yaml, or the browser tests can't find Chromium.
ARG PLAYWRIGHT_VERSION=1.66.1

# The browser QA and the designer use. It drives the same Chromium.
ARG BROWSER_TOOLS_VERSION=0.0.88

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git postgresql-client procps ripgrep \
  && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "pnpm@${PNPM_VERSION}" "playwright@${PLAYWRIGHT_VERSION}" "@playwright/mcp@${BROWSER_TOOLS_VERSION}" \
  && playwright install --with-deps chromium \
  && ln -s /opt/browsers/chromium-*/chrome-linux*/chrome /opt/browsers/chrome \
  && rm -rf /var/lib/apt/lists/* /root/.npm

COPY gateway.mjs load.sh export.sh audit.sh with-local.sh browser.json browser-files.json /opt/luma/
COPY docker-psql.sh /opt/luma/db-only/docker
COPY as-person.mjs /opt/luma/as-person.mjs
RUN chmod 755 /opt/luma/*.sh /opt/luma/db-only/docker /opt/luma/as-person.mjs \
  && ln -s /opt/luma/as-person.mjs /usr/local/bin/as-person \
  && mkdir -p /workspace /store /output && chown node:node /workspace /store /output

ENV DISABLE_UPDATES=1 \
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
  NEXT_TELEMETRY_DISABLED=1 \
  npm_config_update_notifier=false \
  TZ=UTC
USER node
WORKDIR /workspace
