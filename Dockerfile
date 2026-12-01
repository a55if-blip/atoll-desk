# syntax=docker/dockerfile:1.7
# Build on the native builder architecture; only the final runtime stage targets
# the requested Cloud Run architecture.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build
WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm install --global npm@10.9.9 && npm ci --include=optional --cache /tmp/npm-cache
COPY . .

# These are public browser configuration values, not server-side credentials.
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MEASUREMENT_ID
ARG VITE_GOOGLE_MAPS_API_KEY
ENV VITE_FIREBASE_API_KEY=${VITE_FIREBASE_API_KEY}
ENV VITE_FIREBASE_AUTH_DOMAIN=${VITE_FIREBASE_AUTH_DOMAIN}
ENV VITE_FIREBASE_PROJECT_ID=${VITE_FIREBASE_PROJECT_ID}
ENV VITE_FIREBASE_APP_ID=${VITE_FIREBASE_APP_ID}
ENV VITE_FIREBASE_MESSAGING_SENDER_ID=${VITE_FIREBASE_MESSAGING_SENDER_ID}
ENV VITE_FIREBASE_STORAGE_BUCKET=${VITE_FIREBASE_STORAGE_BUCKET}
ENV VITE_FIREBASE_MEASUREMENT_ID=${VITE_FIREBASE_MEASUREMENT_ID}
ENV VITE_GOOGLE_MAPS_API_KEY=${VITE_GOOGLE_MAPS_API_KEY}

RUN npm run build
RUN ./node_modules/.bin/esbuild server.ts --bundle --platform=node --target=node24 --format=esm --packages=external --outfile=server.js
RUN node -e "const fs=require('node:fs'); const p=JSON.parse(fs.readFileSync('package.json','utf8')); const runtime={name:p.name,version:p.version,type:p.type,scripts:{start:'node server.js'},dependencies:p.dependencies}; fs.writeFileSync('package.runtime.json',JSON.stringify(runtime,null,2)+'\n');"

# Runtime stage resolves the requested target architecture and installs only
# production dependencies for that architecture.
FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000


COPY package.json package-lock.json .npmrc ./
RUN npm install --global npm@10.9.9 && npm ci --omit=dev --include=optional --cache /tmp/npm-cache
COPY --from=build /app/package.runtime.json ./package.json
COPY --from=build /app/server.js ./server.js
COPY --from=build /app/src ./src
COPY --from=build /app/dist ./dist

# Run the application as the unprivileged Node user.
USER node

EXPOSE 3000
CMD ["node", "server.js"]
