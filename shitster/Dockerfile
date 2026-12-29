FROM node:22-alpine
# Het versienummer staat voor COPY, zodat een nieuwe versie nooit oude bestanden hergebruikt.
ARG BUILD_VERSION=0.3.1
ARG BUILD_ARCH=amd64
LABEL io.hass.version="${BUILD_VERSION}" io.hass.type="app" io.hass.arch="${BUILD_ARCH}"
RUN echo "${BUILD_VERSION}" > /versie
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
ENV DATA_DIR=/data OPTIONS_FILE=/data/options.json
EXPOSE 3000
CMD ["node", "server.js"]
