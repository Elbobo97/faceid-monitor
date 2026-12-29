FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production TZ=Asia/Samarkand
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY sql ./sql
EXPOSE 8090
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8090/health || exit 1
CMD ["npx", "tsx", "src/main.ts", "all"]
