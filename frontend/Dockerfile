FROM node:20-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# The API's public URL is baked into the static bundle at build time.
ARG VITE_API_URL=http://localhost:5000
ENV VITE_API_URL=$VITE_API_URL
# Optional link to the mobile app (My health, "Connect a device").
ARG VITE_APP_DOWNLOAD_URL=
ENV VITE_APP_DOWNLOAD_URL=$VITE_APP_DOWNLOAD_URL
RUN npm run build

FROM nginx:1.27-alpine
ARG VITE_API_URL=http://localhost:5000
# The CSP's connect-src is rendered at container start from API_ORIGIN
# (override at runtime), defaulting to the URL the bundle was built with.
ENV DEFAULT_API_ORIGIN=$VITE_API_URL
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY docker/19-csp-origins.envsh /docker-entrypoint.d/19-csp-origins.envsh
# Strip Windows line endings (a git checkout on Windows may add them).
RUN sed -i 's/\r$//' /docker-entrypoint.d/19-csp-origins.envsh \
    && chmod +x /docker-entrypoint.d/19-csp-origins.envsh
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
