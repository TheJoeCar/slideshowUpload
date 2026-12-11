#!/usr/bin/env bash
# Helpers for testing transitions against a scratch copy of the app, never the
# real one. Needs a running server (see `start`) with at least two photos.
#   qa.sh sync                     copy the repo's code into the scratch app
#   qa.sh start [port]             (re)start the scratch server
#   qa.sh seed                     log in and upload the photos in $QA_PHOTOS
#   qa.sh config '{"compat_mode": true}'
#   qa.sh state                    show the scratch config
#   qa.sh stop
# Env: QA_DIR (scratch app, default /tmp/slideshow-qa/app), QA_PHOTOS (dir of
# *.jpg to seed), QA_PASSWORD_FILE, PORT (default 8765). `sync` patches view.js
# in the scratch copy so the slideshow logs transition errors instead of
# swallowing them; capture.mjs reports them.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
QA_DIR=${QA_DIR:-/tmp/slideshow-qa/app}
PORT=${PORT:-8765}
BASE=${QA_BASE:-http://127.0.0.1:$PORT}
[ -x "$repo/.venv/bin/python" ] && PY="$repo/.venv/bin/python" || PY=python3

login() {
  : "${QA_PASSWORD_FILE:?set QA_PASSWORD_FILE to a file holding the scratch admin password}"
  curl -fsS -c "$QA_DIR/jar" -H 'Content-Type: application/json' \
    -d "{\"password\":\"$(cat "$QA_PASSWORD_FILE")\"}" "$BASE/api/admin/login" >/dev/null
}

case "${1:-}" in
  sync)
    mkdir -p "$QA_DIR/data" "$QA_DIR/static" "$QA_DIR/templates"
    rsync -a --delete "$repo/static/" "$QA_DIR/static/"
    rsync -a --delete "$repo/templates/" "$QA_DIR/templates/"
    cp "$repo/app.py" "$QA_DIR/app.py"
    "$PY" - <<'PY'
from pathlib import Path
import os
p = Path(os.environ["QA_DIR"]) / "static/view.js"
s = p.read_text()
pairs = [
    (
        "    } catch (_) {\n      // A broken effect should never stall the slideshow\n    }",
        "    } catch (err) {\n      console.error('QA transition error', name, (err && err.stack) || err);\n    }",
    ),
    (
        "        } catch (_) {\n          prepared = null;\n        }",
        "        } catch (err) {\n          console.error('QA prepare error', name, (err && err.stack) || err);\n          prepared = null;\n        }",
    ),
]
for a, b in pairs:
    assert a in s, a
    s = s.replace(a, b)
p.write_text(s)
PY
    echo "synced $(date +%T)"
    ;;
  start)
    pkill -f "$QA_DIR/app.py" 2>/dev/null || true
    sleep 0.3
    # By full path, so `stop` can find it again by name
    PORT=$PORT nohup "$PY" "$QA_DIR/app.py" > "$QA_DIR/server.log" 2>&1 &
    for _ in $(seq 1 40); do
      curl -fsS "$BASE/api/config" >/dev/null 2>&1 && break
      sleep 0.25
    done
    curl -fsS "$BASE/api/config" >/dev/null && echo "scratch server up on $BASE"
    ;;
  seed)
    : "${QA_PHOTOS:?set QA_PHOTOS to a directory of photos to upload}"
    login
    args=()
    for f in "$QA_PHOTOS"/*.jpg; do args+=(-F "images=@$f"); done
    curl -fsS -b "$QA_DIR/jar" "${args[@]}" "$BASE/api/admin/upload" \
      | "$PY" -c 'import json,sys; print("seeded", len(json.load(sys.stdin)["images"]), "photos")'
    ;;
  config)
    login
    curl -fsS -b "$QA_DIR/jar" -H 'Content-Type: application/json' -d "${2}" "$BASE/api/admin/config" >/dev/null && echo "config updated"
    ;;
  state)
    login
    curl -fsS -b "$QA_DIR/jar" "$BASE/api/images" | "$PY" -c '
import json, sys
d = json.load(sys.stdin)
print({k: d[k] for k in ("slide_duration", "theme", "upload_heading", "decorations", "compat_mode", "transition_mode")})
print("transitions:", len(d["transitions"]), "| images:", len(d["images"]), "| qr:", d["qr"]["theme"], d["qr"]["enabled"])
'
    ;;
  stop)
    pkill -f "$QA_DIR/app.py" 2>/dev/null && echo "stopped" || echo "not running"
    ;;
  *)
    sed -n '2,10p' "$0"
    ;;
esac
