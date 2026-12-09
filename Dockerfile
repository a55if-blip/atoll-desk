FROM us-central1-docker.pkg.dev/serverless-runtimes/google-22/runtimes/nodejs22@sha256:d5d50b68b9b3d91b85d48ce90f317dab2dcbb3ba98f8c9c00a9490f02187dc81
WORKDIR /app
COPY . .
RUN npm install --legacy-peer-deps --ignore-scripts
EXPOSE 3000
CMD ["sh", "-c", "if [ -f server.js ]; then node server.js; else npm start; fi"]
