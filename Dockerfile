FROM node:22-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --include=dev

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && chown -R node:node /app

USER node
# Polling mode, suitable for a single always-running container.
# For webhook mode, use: npx next start --hostname 0.0.0.0
EXPOSE 3000
CMD ["npm", "run", "poll"]
