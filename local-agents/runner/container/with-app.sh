#!/bin/sh
# Makes the app in the container named first look like http://localhost:3000, then runs the rest.
# Browsers only allow the offline features on localhost or https.
set -eu
app=$1
shift
mkdir -p /output/screens
node -e '
  require("node:net").createServer((near) => {
    const far = require("node:net").connect(3000, process.argv[1]);
    near.pipe(far).pipe(near);
    near.on("error", () => far.destroy());
    far.on("error", () => near.destroy());
  }).listen(3000, "127.0.0.1");
' "$app" &
exec "$@"
