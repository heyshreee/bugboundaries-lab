# Stage 1: Build customer frontend
FROM node:20-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json ./
RUN rm -f package-lock.json && npm install
COPY frontend/ ./
RUN node node_modules/vite/bin/vite.js build

# Stage 2: Build agent dashboard
FROM node:20-slim AS agent-build
WORKDIR /app/agent
COPY agent/package.json ./
RUN rm -f package-lock.json && npm install
COPY agent/ ./
RUN node node_modules/vite/bin/vite.js build

# Stage 3: Production
FROM node:20-alpine
WORKDIR /app
COPY api/package.json ./api/
RUN cd api && npm install --production
COPY api/ ./api/
COPY --from=frontend-build /app/frontend/build ./frontend/build
COPY --from=agent-build /app/agent/build ./agent/build
EXPOSE 3022
CMD ["node", "api/server.js"]
