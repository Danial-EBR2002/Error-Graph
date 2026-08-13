FROM node:22-alpine AS build
WORKDIR /workspace
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN npm ci && npm run build -w @error-graph/shared && npm run build -w @error-graph/graph-engine && npm run build -w @error-graph/ai-context && npm run build -w @error-graph/api

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S errorgraph && adduser -S -G errorgraph errorgraph
COPY --from=build /workspace/package.json /workspace/package-lock.json ./
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/packages ./packages
COPY --from=build /workspace/apps/api ./apps/api
USER errorgraph
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
