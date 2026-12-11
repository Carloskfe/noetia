#!/usr/bin/env bash
# Can the checks of ./uat fail? Throw-away copies of the demonstration are broken on purpose, one thing at a time, and the check must
# say so. Everything stays on the loopback and this computer's own address. Stop the demonstration first. About 3 minutes.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; REAL="$HOME/noetia-uat"; T="$(mktemp -d)"; BAD=0; export NOETIA_UAT_HOME="$T/home"
trap '[ -x "$T/demo/uat" ] && "$T/demo/uat" stop >/dev/null 2>&1; [ -n "${D:-}" ] && kill $D 2>/dev/null; rm -rf "$T"' EXIT
verdict() { if [ "$1" = 0 ]; then echo "PASS  $2"; else echo "FAIL  $2"; BAD=1; fi; }
fresh() { [ -x "$T/demo/uat" ] && "$T/demo/uat" stop >/dev/null 2>&1; rm -rf "$T/demo" "$T/home"; cp -r "$HERE" "$T/demo"; mkdir -p "$T/home"; ln -s "$REAL/app" "$REAL/books" "$T/home/"; }
# broken <what> <file> <text> <replacement> <expected words>
broken() { fresh; python3 -I - "$T/demo/$2" "$3" "$4" <<'P' || { verdict 1 "$1 (pattern)"; return; }
import sys
f, a, b = sys.argv[1:]; t = open(f).read(); assert t.count(a) == 1, t.count(a); open(f, 'w').write(t.replace(a, b))
P
  "$T/demo/uat" start > "$T/s" 2>&1 || { verdict 1 "$1 (did not start: $(tail -2 "$T/s"))"; return; }
  "$T/demo/uat" isolation > "$T/o" 2>&1; R=$?; [ $R != 0 ] && grep -qE "STOP.*$5" "$T/o"; verdict $? "noticed: $1"; [ $R = 0 ] && cat "$T/o"; }

fresh; "$T/demo/uat" start > /dev/null 2>&1; "$T/demo/uat" isolation > "$T/o" 2>&1; verdict $? "the unbroken copy is isolated"
broken "another listening address" server.mjs "server.listen(PORT, '127.0.0.1'," "http.createServer().listen(3977, '127.0.0.1'); server.listen(PORT, '127.0.0.1'," "unexpected listening"
fresh; sed -i "s|\['--require', path.join(HERE, 'net-guard.cjs'), 'server.js'\]|['server.js']|" "$T/demo/server.mjs"; "$T/demo/uat" start > /dev/null 2>&1; [ $? != 0 ] && grep -q 'starting the program' "$T/home/run/blocked.log"; verdict $? "the app cannot even be started without its guard"
broken "a guard that lets everything through" net-guard.cjs "if (o.path || !LOCAL.has(host) || !ALLOWED.has(Number(o.port))) {" "if (false) {" "the guard let something through"
# A connection to this computer's own outer address, as a stand-in for another computer.
OWN="$(hostname -I | awk '{print $1}')"; python3 -I -c "
import socket,time
s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); s.bind(('$OWN',3978)); s.listen(); k=[]
while True: k.append(s.accept())" > /dev/null 2>&1 & D=$!
broken "a connection that leaves the loopback" net-guard.cjs "const connect = net.Socket.prototype.connect;" "const connect = net.Socket.prototype.connect; connect.call(new net.Socket(), { host: '$OWN', port: 3978 });" "connections elsewhere: $OWN"
kill $D; D=""
broken "a key in the environment" server.mjs "PORT: String(APP_PORT)," "PORT: String(APP_PORT), STRIPE_SECRET_KEY: 'not-a-key'," "was given: STRIPE_SECRET_KEY"
broken "a refused attempt of the app" server.mjs "server.on('error'," "http.get('http://192.0.2.1/').on('error', () => {}); server.on('error'," "refused attempts"
broken "no browser rule" server.mjs "res.writeHead(from.statusCode, { ...from.headers, 'content-security-policy': HEADERS['content-security-policy']," "res.writeHead(from.statusCode, { ...from.headers," "browser rule is missing"
fresh; "$T/demo/uat" isolation > "$T/o" 2>&1; [ $? != 0 ]; verdict $? "refuses to speak about a demonstration that is not running"

echo "-- stopping"
fresh; "$T/demo/uat" start > /dev/null 2>&1; sleep 300 & D=$!; BEFORE="$(docker ps -q | sort | xargs)"; "$T/demo/uat" stop > "$T/o" 2>&1; verdict $? "stop leaves nothing of it running"
kill -0 $D 2>/dev/null && [ "$BEFORE" = "$(docker ps -q | sort | xargs)" ]; verdict $? "another program and the containers go on"; kill $D; D=""
fresh; "$T/demo/uat" start > /dev/null 2>&1; kill -9 "$(cat "$T/home/run/server.pid")"; sleep 2.5; "$T/demo/uat" confirm > /dev/null 2>&1; verdict $? "if the program in front dies, the app ends by itself"
fresh; mkdir -p "$T/home/run"; sleep 300 & D=$!; echo $D > "$T/home/run/server.pid"; "$T/demo/uat" stop > /dev/null 2>&1; kill -0 $D 2>/dev/null; verdict $? "a number that belongs to another program is not stopped"; kill $D; D=""

echo "-- acceptance"
fresh; SHA="$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["sha"])' "$REAL/app/build.json")"; g() { git -C "$T/demo" -c user.name=t -c user.email=t@example.invalid "$@" >/dev/null 2>&1; }; g init; g add -A; g commit -m 1
accept() { printf '{"acceptedCommit": %s, "record": %s}' "$1" "$2" > "$T/demo/pa-acceptance.json"; [ "$3" = commit ] && g commit -am x; "$T/demo/uat" check > "$T/o" 2>&1; grep -q "acceptance of this version is recorded" "$T/o"; }
REC='"https://github.com/Carloskfe/noetia/pull/104#issuecomment-1"'
accept null null commit; [ $? != 0 ]; verdict $? "nothing recorded: preview"
accept "\"$SHA\"" "$REC" no; [ $? != 0 ]; verdict $? "written but not committed: preview"
accept "\"$SHA\"" null commit; [ $? != 0 ]; verdict $? "without PA's statement: preview"
accept "\"${SHA/d/e}\"" "$REC" commit; [ $? != 0 ]; verdict $? "another commit: preview"
accept "\"$SHA\"" "$REC" commit; verdict $? "this commit, with the statement, committed: reviewed"

echo "-- records"
fresh; mkdir -p "$T/home/evidence"; echo '{"sha":"aaaaaaaaaa","buildId":"old","status":"preview","results":{"R-1":{"result":"pass"}}}' > "$T/home/evidence/uat-record.json"; echo old > "$T/home/evidence/uat-record.md"
"$T/demo/uat" collect > /dev/null 2>&1; [ $? != 0 ]; verdict $? "a record of another build is not collected as this one's"
"$T/demo/uat" start > /dev/null 2>&1; [ "$(curl -s localhost:3900/demo/record)" = '{}' ]; verdict $? "a new build begins with an empty record"
ls "$T"/home/evidence/archive/*-aaaaaaa-preview/uat-record.md > /dev/null 2>&1; verdict $? "the earlier record is kept, whole, beside it"
"$T/demo/uat" stop > /dev/null 2>&1
[ $BAD = 0 ] && echo "All checks can fail, and did." || echo "Some checks did not do their work."; exit $BAD
