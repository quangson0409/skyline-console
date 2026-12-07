# Multi-stage Docker build for Skyline Console Vite
FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
ARG VITE_LOG_DASHBOARD_URL=
ENV VITE_LOG_DASHBOARD_URL=$VITE_LOG_DASHBOARD_URL
RUN npm run build

FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
