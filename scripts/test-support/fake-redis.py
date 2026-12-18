"""Isolated Redis emulator for API tests. No production connection or persistence."""
import json
import os
import sys

if os.environ.get("MASTER_SUITE_FAKE_REDIS_MODULES"):
    sys.path.insert(0, os.path.abspath(os.environ["MASTER_SUITE_FAKE_REDIS_MODULES"]))
from fakeredis import TcpFakeServer

server = TcpFakeServer(("127.0.0.1", 0), server_type="redis")
server.daemon_threads = True
print(json.dumps({"port": server.server_address[1]}), flush=True)
try:
    server.serve_forever()
finally:
    server.server_close()
