# Nightly backups (docker-compose.yml, service "backup"): PostgreSQL's own tools, plus age to encrypt the copies that
# leave the server (https://age-encryption.org).
FROM postgres:19-alpine@sha256:cac45fb483caee3668946088a1c0532db89d5285c28dbfeac889b4068296e06f
RUN apk add --no-cache age
