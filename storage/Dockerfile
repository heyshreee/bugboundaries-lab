FROM node:20-alpine

WORKDIR /app

RUN mkdir -p /data/uploads

COPY package.json ./
RUN npm install --production

COPY . .

EXPOSE 3011

CMD ["node", "server.js"]
