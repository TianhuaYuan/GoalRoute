"""TCP proxy that accepts a client HTTP request, forwards to uvicorn, but on
response path either forwards normally (mode 0) or drops the connection after
the upstream has fully responded (mode 1) -- simulating lost response after
server-side commit.

Usage: python proxy.py <listen_port> <upstream_port> <drop_mode>
"""
import socket
import sys
import threading

LISTEN = int(sys.argv[1])
UPSTREAM = int(sys.argv[2])
DROP = int(sys.argv[3])


def relay(client_sock):
    upstream = socket.create_connection(("127.0.0.1", UPSTREAM))
    req = b""
    client_sock.settimeout(10)
    try:
        while b"\r\n\r\n" not in req:
            chunk = client_sock.recv(65536)
            if not chunk:
                break
            req += chunk
        # handle Content-Length body
        header, _, rest = req.partition(b"\r\n\r\n")
        clen = 0
        for line in header.split(b"\r\n"):
            if line.lower().startswith(b"content-length:"):
                clen = int(line.split(b":")[1].strip())
        while len(rest) < clen:
            chunk = client_sock.recv(65536)
            if not chunk:
                break
            rest += chunk
        upstream.sendall(header + b"\r\n\r\n" + rest)

        upstream.setblocking(True)
        upstream.settimeout(20)
        response = b""
        while True:
            chunk = upstream.recv(65536)
            if not chunk:
                break
            response += chunk
            # single request, Connection: close expected from client; stop when upstream closes
        print(f"[PROXY] upstream responded bytes={len(response)} drop={DROP}", flush=True)
        if not DROP:
            client_sock.sendall(response)
        else:
            # send nothing, just close -> client sees connection reset / empty reply
            print("[PROXY] response dropped after upstream commit", flush=True)
    except Exception as e:
        print(f"[PROXY] error {type(e).__name__}: {str(e)[:120]}", flush=True)
    finally:
        try:
            upstream.close()
        except Exception:
            pass
        try:
            client_sock.close()
        except Exception:
            pass


srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", LISTEN))
srv.listen(5)
print(f"[PROXY] listening {LISTEN} -> {UPSTREAM} drop={DROP}", flush=True)
while True:
    c, _ = srv.accept()
    threading.Thread(target=relay, args=(c,), daemon=True).start()
