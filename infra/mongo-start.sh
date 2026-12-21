#!/bin/bash
# A replica set with passwords needs a keyfile, owned by mongodb and private.
set -euo pipefail
: "${MONGO_KEYFILE:?set MONGO_KEYFILE}"
printf '%s' "$MONGO_KEYFILE" > /etc/mongo-keyfile
chown mongodb:mongodb /etc/mongo-keyfile
chmod 400 /etc/mongo-keyfile
exec docker-entrypoint.sh mongod --replSet rs0 --keyFile /etc/mongo-keyfile --bind_ip_all --wiredTigerCacheSizeGB 0.5
