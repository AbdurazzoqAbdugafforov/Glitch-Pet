FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/admin/package.json ./apps/admin/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared ./packages/shared
COPY apps/admin ./apps/admin
RUN npm run build --workspace=@glitch-pet/shared
RUN npm run build --workspace=@glitch-pet/admin

FROM nginx:1.27-alpine
COPY infra/nginx-spa.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 80
