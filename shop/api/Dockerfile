# Stage 1: Build React frontend
FROM node:20-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json ./
RUN rm -f package-lock.json && npm install
COPY frontend/ ./
RUN node node_modules/vite/bin/vite.js build

# Stage 2: Production
FROM node:20-alpine
WORKDIR /app
COPY api/package.json ./api/
RUN cd api && npm install --production
COPY api/ ./api/
COPY --from=frontend-build /app/frontend/build ./frontend/build
EXPOSE 3002
CMD ["node", "api/server.js"]
