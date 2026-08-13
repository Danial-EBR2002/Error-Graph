FROM node:22-alpine AS build
WORKDIR /workspace
ARG VITE_API_URL=http://localhost:4000
ENV VITE_API_URL=$VITE_API_URL
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN npm ci && npm run build -w @error-graph/shared && npm run build -w @error-graph/graph-engine && npm run build -w @error-graph/ai-context && npm run build -w @error-graph/web

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
