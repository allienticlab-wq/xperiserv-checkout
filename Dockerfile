# Allientic Checkout — Production Self-Hosted Dockerfile (Easypanel & Docker Ready)
# Target Domain: https://checkout.allienticlab.in

FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm install --include=dev --legacy-peer-deps

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["sh", "-c", "timeout 20 npx drizzle-kit push --force --config=src/db/drizzle.config.ts < /dev/null || echo '[startup] drizzle-kit skipped; server startup compat sync will handle additive schema'; exec npx tsx server.ts"]
