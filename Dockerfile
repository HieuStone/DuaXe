# ---- Giai đoạn 1: build giao diện web (vite) ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- Giai đoạn 2: chạy server game (phục vụ dist + WebSocket /ws) ----
FROM node:22-alpine
ENV NODE_ENV=production PORT=2567
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/net ./src/net
EXPOSE 2567
USER node
CMD ["npx", "tsx", "server/index.ts"]
