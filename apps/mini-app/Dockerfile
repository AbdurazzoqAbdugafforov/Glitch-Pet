FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/mini-app/package.json ./apps/mini-app/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared ./packages/shared
COPY apps/mini-app ./apps/mini-app
RUN npm run build --workspace=@glitch-pet/shared
RUN npm run build --workspace=@glitch-pet/mini-app

FROM nginx:1.27-alpine
COPY infra/nginx-miniapp.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/mini-app/dist /usr/share/nginx/html
EXPOSE 80
