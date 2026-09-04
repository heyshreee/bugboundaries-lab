FROM node:20-alpine
WORKDIR /app
COPY api/package.json ./api/
RUN cd api && npm install --production
COPY . .
EXPOSE 3022
CMD ["node", "api/server.js"]
