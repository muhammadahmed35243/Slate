# Slate API (Express). Built from the repo root so the workspace lockfile is used:
#   docker compose up -d --build
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# Install only the server's production dependencies, exactly as locked.
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --omit=dev --workspace server --include-workspace-root=false && npm cache clean --force

COPY server/src server/src

# Run as the image's non-root user.
USER node
WORKDIR /app/server
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/api/health >/dev/null || exit 1

CMD ["node", "src/server.js"]
