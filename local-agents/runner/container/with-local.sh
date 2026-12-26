#!/bin/sh
# Makes programs in other containers look like they run in this one, then runs the rest.
# Usage: with-local.sh "<port>=<container>:<port> ..." <command>
# The tests accept only a database at the computer's own address, so they can never touch a real
# one, and browsers allow the offline features only on localhost or https.
set -eu
doors=$1
shift
mkdir -p /output/screens
ready=$(mktemp -u)
mkfifo "$ready"
node -e '
  const net = require("node:net");
  const doors = process.argv[1].split(" ").filter(Boolean);
  let closed = doors.length;
  if (!closed) console.log("ready");
  for (const door of doors) {
    const [port, host, far] = door.split(/[=:]/);
    net.createServer((near) => {
      const other = net.connect(Number(far), host);
      near.pipe(other).pipe(near);
      near.on("error", () => other.destroy());
      other.on("error", () => near.destroy());
    }).listen(Number(port), "127.0.0.1", () => { if (!--closed) console.log("ready"); });
  }
' "$doors" > "$ready" &
read -r _ < "$ready"
rm "$ready"
exec "$@"
