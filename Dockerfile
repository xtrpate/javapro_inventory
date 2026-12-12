FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/
RUN npm ci
COPY frontend/ frontend/
COPY shared/ shared/
RUN npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV HOST=0.0.0.0
WORKDIR /app
COPY package*.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/src/ backend/src/
COPY shared/ shared/
COPY database/ database/
COPY --from=build /app/frontend/dist/ frontend/dist/
USER node
EXPOSE 3001
CMD ["node", "backend/src/server.js"]
