<p align="center">
  <img alt="khadamstream logo" width="256" height="256" src="https://raw.githubusercontent.com/jimskin03/khadamstream/refs/heads/main/public/img/yas.png"></img>
</p>

# khadamstream

A Stremio addon to stream Asian dramas, series, and movies from multiple providers.
Powered by [TMDB](https://www.themoviedb.org) and [TVDB](https://www.thetvdb.com) for metadata.

WARNING: There is no hosted video content on this repo!!

This project is based on [yastream](https://github.com/hoangtamthai/yastream).

# How to use

Open a running khadamstream server, choose catalog and stream providers, then install the manifest in Stremio.

The default config catalogs and streams from the built-in providers.

# Self-host

Build and run this repository with Docker Compose:

```yaml
services:
  khadamstream:
    build: .
    image: khadamstream:latest
    container_name: khadamstream
    network_mode: host
    env_file: .env
    restart: unless-stopped
```

```sh
cp .env.example .env
docker compose up -d --build
```

Or build and run the image directly:

```sh
docker build -t khadamstream:latest .
docker run -d \
  --name khadamstream \
  --network host \
  --env-file .env \
  --restart unless-stopped \
  khadamstream:latest
```

`TMDB_API_KEY` is required. Other values are optional. Defaults are documented in [.env.example](.env.example). The server listens on port 55913.

# Development

Install the dependencies:

```sh
pnpm i
```

Start the development server (no hot reload):

```sh
pnpm dev
```

Build and run a standalone server:

```sh
pnpm build
pnpm start
```

# Support

- Star [khadamstream](https://github.com/jimskin03/khadamstream)
- Send bugs, feedback, or feature suggestions

# Inspiration

- [yastream](https://github.com/hoangtamthai/yastream)
- [udb](https://github.com/Prudhvi-pln/udb)
- [kiss-dl](https://github.com/debakarr/kisskh-dl)
- [webstremr](https://github.com/webstreamr/webstreamr)
