# ---------- Stage 1: Builder ----------
FROM node:20 AS builder

WORKDIR /app

COPY package.json .
RUN npm install --omit=dev

COPY index.js .

# ---------- Stage 2: Final / Runtime ----------
FROM node:20-alpine AS final

WORKDIR /app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/index.js .
COPY --from=builder /app/package.json .

EXPOSE 3000

CMD ["node", "index.js"]