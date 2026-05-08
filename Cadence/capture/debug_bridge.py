#!/usr/bin/env python3
"""Direct TCP debug client for BoomFlow Capture Bridge."""
import socket
import json
import hmac
import hashlib
import sys
import time

PORT = 8330
HMAC_KEY = b"boomflow-bridge-hmac-v1-9f3a7c2e8d1b"

def send_command(command, params=None):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    timeout = 300 if command not in ("ping", "status") else 10
    sock.settimeout(timeout)
    sock.connect(("127.0.0.1", PORT))

    # Read challenge
    challenge_line = b""
    while not challenge_line.endswith(b"\n"):
        challenge_line += sock.recv(4096)
    challenge = json.loads(challenge_line)["challenge"]
    print(f"[challenge] {challenge}")

    # Compute HMAC
    mac = hmac.new(HMAC_KEY, challenge.encode(), hashlib.sha256).hexdigest()

    # Send request
    request_id = f"debug-{int(time.time()*1000)}"
    payload = json.dumps({
        "id": request_id,
        "command": command,
        "params": params or {},
        "timeout": timeout * 1000,
        "hmac": mac
    })
    print(f"[send] {payload}")
    sock.sendall((payload + "\n").encode())

    # Read response
    resp_line = b""
    while not resp_line.endswith(b"\n"):
        resp_line += sock.recv(65536)
    sock.close()

    resp = json.loads(resp_line)
    print(f"\n[response]\n{json.dumps(resp, indent=2, ensure_ascii=False)}")
    return resp

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python debug_bridge.py <command> [params_json]")
        print("Examples:")
        print("  python debug_bridge.py ping")
        print('  python debug_bridge.py createOffpage \'{"direction":"input","mode":"wire-net"}\'')
        print('  python debug_bridge.py createOffpage \'{"direction":"output","mode":"offpage"}\'')
        sys.exit(1)

    cmd = sys.argv[1]
    params = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
    send_command(cmd, params)
