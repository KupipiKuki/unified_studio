#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AG0 Python prototype self-test (stdlib only, synthetic fixtures).

Runs ``server.py`` as a subprocess against disposable scratch workspaces
under the approved temp area and exercises every contract operation, fault,
and defense that can be tested independently of the browser shell:

    python prototypes/ag0/python/selftest.py [--keep]

Exit code 0 = no FAIL results. PASS/FAIL/SKIP/UNRUN are printed per check
plus a summary. Fixture content matches the AG0 corpus identities
(AG0-TF-03 transfer, AG0-RT-02 CRLF save) reconstructed in memory.
"""

import base64
import hashlib
import http.client
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(HERE, "server.py")
REPO_ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))

# -- fixtures (content-derived identities from docs/handoffs/ag0-fixtures.md) --

TF03 = b"# AG0\n\nAG0-MD-MARKER body"            # sha256 214bb759...a192
TF03_SHA = "214bb759bf0be554752865cfdeaa389af5fd539fd0c216acc7ca533ee8c6a192"
RT02 = b"alpha\r\nbeta\r\n"                       # sha256 98ab4d3a...fc80
RT02_SHA = "98ab4d3aeab1e120560e942e2df6a0db1147bf94bafcf1590000ffb3c2b6fc80"

MAX_BODY = 128 * 1024
JOURNAL_LIMIT = 8 * 1024 * 1024
STATE_NAME = ".ag0-transfers.json"
PEER = "http://127.0.0.1:41001"


def make_dir_link(link, target):
    """Create a directory link at ``link`` -> ``target``; return the kind used.

    Windows developer shells often cannot make real symlinks (EPERM) but can
    make junctions, so try symlink first and fall back to a junction on nt.
    Raises Skipped when neither mechanism is available."""
    try:
        os.symlink(target, link, target_is_directory=True)
        return "symlink"
    except OSError:
        if os.name == "nt":
            r = subprocess.run(["cmd", "/c", "mklink", "/J", link, target],
                               capture_output=True, timeout=20)
            if r.returncode == 0 and os.path.lexists(link):
                return "junction"
        raise Skipped("cannot create a directory link/junction here")


def remove_dir_link(link):
    """Remove a directory symlink/junction without touching its target."""
    try:
        if os.path.isdir(link) and not os.path.islink(link) and os.name == "nt" \
                and hasattr(os.path, "isjunction") and os.path.isjunction(link):
            os.rmdir(link)
        else:
            os.unlink(link)
    except OSError:
        try:
            os.rmdir(link)
        except OSError:
            pass


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def make_doc(raw=TF03, **over):
    doc = {
        "id": "ag0-document",
        "revision": 1,
        "format": "markdown",
        "encoding": "utf-8",
        "lineEndings": "lf",
        "dirty": False,
        "bytesBase64": base64.b64encode(raw).decode("ascii"),
    }
    doc.update(over)
    return doc


NO_TOKEN = object()
SCRATCH = None
RESULTS = []


class Skipped(Exception):
    pass


def read_line(stream, timeout=20.0):
    box = queue.Queue()

    def _r():
        try:
            box.put(stream.readline())
        except Exception as exc:  # noqa: BLE001
            box.put(("err", exc))

    threading.Thread(target=_r, daemon=True).start()
    try:
        value = box.get(timeout=timeout)
    except queue.Empty:
        raise TimeoutError("timed out waiting for stream line") from None
    if isinstance(value, tuple):
        raise value[1]
    return value


def request(port, method, path, *, body=None, raw=None, token=NO_TOKEN,
            origin=None, host=None, ctype="application/json", timeout=10.0):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    headers = {}
    if host is not None:
        headers["Host"] = host
    if origin is not None:
        headers["Origin"] = origin
    if token is not NO_TOKEN and token is not None:
        headers["X-AG0-Session"] = token
    if raw is not None:
        data = raw
    elif body is not None:
        data = json.dumps(body).encode("utf-8")
    else:
        data = None
    if data is not None and ctype is not None:
        headers["Content-Type"] = ctype
    try:
        conn.request(method, path, body=data, headers=headers)
        resp = conn.getresponse()
        payload = resp.read()
        return resp.status, {k.lower(): v for k, v in resp.getheaders()}, payload
    finally:
        conn.close()


class Server:
    """Launched server.py subprocess with readiness capture."""

    def __init__(self, name, workspace, peer=PEER, env=None):
        self.name = name
        self.workspace = workspace
        self.env_over = dict(env or {})
        self.log_path = os.path.join(SCRATCH, f"{name}.log")
        self.logfile = open(self.log_path, "ab")
        env_map = os.environ.copy()
        env_map.update(self.env_over)
        flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
        self.p = subprocess.Popen(
            [sys.executable, SERVER, "--workspace", workspace, "--peer-origin", peer],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.logfile,
            env=env_map, cwd=REPO_ROOT, creationflags=flags,
        )
        line = read_line(self.p.stdout)
        if not line:
            raise RuntimeError(f"{name}: no readiness line; stderr:\n{self.stderr_text()}")
        self.ready = json.loads(line)
        if list(self.ready) != ["origin"]:
            raise RuntimeError(f"{name}: unexpected readiness keys {list(self.ready)}")
        m = re.fullmatch(r"http://127\.0\.0\.1:(\d+)", self.ready["origin"])
        if not m:
            raise RuntimeError(f"{name}: bad readiness origin {self.ready['origin']!r}")
        self.origin = self.ready["origin"]
        self.port = int(m.group(1))
        self.stdout_extra = None
        status, _, payload = request(self.port, "GET", "/config.json")
        assert status == 200, f"{name}: config fetch got {status}"
        cfg = json.loads(payload)
        self.token = cfg["sessionToken"]

    def stderr_text(self):
        try:
            with open(self.log_path, "rb") as fh:
                return fh.read().decode("utf-8", "replace")
        except OSError:
            return ""

    def graceful_stop(self, timeout=12.0):
        if os.name == "nt":
            os.kill(self.p.pid, signal.CTRL_BREAK_EVENT)
        else:
            self.p.terminate()
        rc = self.p.wait(timeout=timeout) if _wait(self.p, timeout) else None
        if rc is None:
            self.p.kill()
            self.p.wait(timeout=5)
        self.stdout_extra = self.p.stdout.read()
        self.logfile.close()
        return rc

    def exit_now(self, timeout=8.0):
        self.p.kill()
        rc = self.p.wait(timeout=timeout) if _wait(self.p, timeout) else None
        self.stdout_extra = self.p.stdout.read()
        self.logfile.close()
        return rc


def _wait(proc, timeout):
    try:
        proc.wait(timeout=timeout)
        return True
    except subprocess.TimeoutExpired:
        return False


def run_cli(args, timeout=20):
    return subprocess.run([sys.executable, SERVER] + args,
                          capture_output=True, timeout=timeout, cwd=REPO_ROOT)


def check(name, fn):
    try:
        ok, note = fn()
        status = "PASS" if ok else "FAIL"
    except Skipped as exc:
        status, note = "SKIP", str(exc)
    except Exception as exc:  # noqa: BLE001
        status, note = "FAIL", f"exception {exc.__class__.__name__}: {exc}"
    RESULTS.append((name, status, note))
    print(f"[{status}] {name}: {note}", flush=True)


def json_of(payload):
    return json.loads(payload.decode("utf-8"))


def has_cors(headers):
    return any(k.startswith("access-control-") for k in headers)


def ws_listing(workspace):
    return sorted(os.listdir(workspace))


# -- individual checks --------------------------------------------------------

def make_lifecycle_checks():
    def a1_no_args():
        r = run_cli([])
        return r.returncode == 2 and not r.stdout.strip(), f"rc={r.returncode} out={r.stdout[:40]!r}"

    def a2_missing_workspace():
        r = run_cli(["--workspace", os.path.join(SCRATCH, "does-not-exist"), "--peer-origin", PEER])
        return r.returncode == 2 and b"workspace" in r.stderr.lower() and not r.stdout.strip(), \
            f"rc={r.returncode} err={r.stderr.decode(errors='replace').strip()[:90]!r}"

    def a3_workspace_is_file():
        p = os.path.join(SCRATCH, "not-a-dir.txt")
        with open(p, "wb") as fh:
            fh.write(b"x")
        r = run_cli(["--workspace", p, "--peer-origin", PEER])
        return r.returncode == 2 and not r.stdout.strip(), f"rc={r.returncode}"

    def a4_peer_not_loopback():
        r = run_cli(["--workspace", SCRATCH, "--peer-origin", "http://example.com"])
        return r.returncode == 2 and not r.stdout.strip(), f"rc={r.returncode}"

    def a5_peer_https():
        r = run_cli(["--workspace", SCRATCH, "--peer-origin", "https://127.0.0.1:8080"])
        return r.returncode == 2 and not r.stdout.strip(), f"rc={r.returncode}"

    return [
        ("A1 CLI rejects missing arguments (exit 2, no readiness)", a1_no_args),
        ("A2 CLI rejects nonexistent workspace", a2_missing_workspace),
        ("A3 CLI rejects file workspace", a3_workspace_is_file),
        ("A4 CLI rejects non-loopback peer origin", a4_peer_not_loopback),
        ("A5 CLI rejects https peer origin", a5_peer_https),
    ]


def make_defense_checks(s):
    def c1_config():
        status, hdrs, payload = request(s.port, "GET", "/config.json", token=None)
        obj = json_of(payload)
        want = {"version": 1, "mode": "python", "peerOrigin": PEER}
        token = obj.get("sessionToken")
        ok = (status == 200 and all(obj.get(k) == v for k, v in want.items())
              and isinstance(token, str) and len(token) >= 16
              and "application/json" in hdrs.get("content-type", "")
              and not has_cors(hdrs))
        return ok, f"config={ {k: obj.get(k) for k in want} } token_len={len(token or '')}"

    def c2_host_mismatch():
        st_api, _, p_api = request(s.port, "GET", "/api/v1/document?transferId=t1", token=s.token, host="127.0.0.1:1")
        st_static, _, _ = request(s.port, "GET", "/config.json", host="evil.example:80")
        st_post, _, _ = request(s.port, "POST", "/api/v1/save", body={}, token=s.token, origin=s.origin, host="localhost:9")
        ok = (st_api == 403 and json_of(p_api) == {"error": "forbidden"}
              and st_static == 403 and st_post == 403)
        return ok, f"api/static/post Host-mismatch statuses {st_api}/{st_static}/{st_post} all 403"

    def c3_token_required():
        st1, _, p1 = request(s.port, "GET", "/api/v1/document?transferId=t1")
        st2, _, _ = request(s.port, "GET", "/api/v1/document?transferId=t1", token="wrong-token")
        st3, _, _ = request(s.port, "POST", "/api/v1/save", origin=s.origin,
                            body={"version": 1, "name": "ag0-t.txt", "bytesBase64": "eA=="})
        st4, _, _ = request(s.port, "POST", "/api/v1/save", origin=s.origin, token="wrong-token",
                            body={"version": 1, "name": "ag0-t.txt", "bytesBase64": "eA=="})
        ok = st1 == 401 and st2 == 401 and st3 == 401 and st4 == 401 \
            and json_of(p1) == {"error": "unauthorized"}
        return ok, f"GET-missing={st1} GET-wrong={st2} POST-missing={st3} POST-wrong={st4} (expect 401)"

    def c4_origin():
        st_post_missing, _, _ = request(s.port, "POST", "/api/v1/save", token=s.token,
                                        body={"version": 1, "name": "ag0-o.txt", "bytesBase64": "eA=="})
        st_post_wrong, _, _ = request(s.port, "POST", "/api/v1/save", token=s.token, origin="http://127.0.0.1:1",
                                      body={"version": 1, "name": "ag0-o.txt", "bytesBase64": "eA=="})
        st_get_wrong, _, _ = request(s.port, "GET", "/api/v1/document?transferId=t1", token=s.token, origin=PEER)
        st_get_ok, _, _ = request(s.port, "GET", "/api/v1/document?transferId=t1", token=s.token, origin=s.origin)
        ok = st_post_missing == 403 and st_post_wrong == 403 and st_get_wrong == 403 and st_get_ok == 404
        return ok, f"POST-no-Origin={st_post_missing} POST-wrong={st_post_wrong} GET-wrong={st_get_wrong} GET-ok={st_get_ok}"

    def c5_no_cors_all():
        samples = []
        for method, path, body in [
            ("GET", "/api/v1/document?transferId=nope", None),
            ("POST", "/api/v1/transfer", {"version": 1, "transferId": "cors-probe", "document": make_doc()}),
            ("GET", "/config.json", None),
        ]:
            _, hdrs, _ = request(s.port, method, path, body=body, token=s.token, origin=s.origin)
            samples.append(has_cors(hdrs))
        return not any(samples), "no Access-Control-* headers observed on tested responses"

    def d7_405_and_501():
        st_get, _, p_get = request(s.port, "GET", "/api/v1/transfer", token=s.token)
        st_put_raw = raw_put(s.port, s.token, s.origin)
        st_unknown, _, p_unknown = request(s.port, "GET", "/api/v1/execute", token=s.token)
        body_ok = json_of(p_get).get("error") == "method-not-allowed"
        exec_ok = st_unknown == 404 and json_of(p_unknown) == {"error": "not-found"}
        # Correction F-C: no framework 501 remains for a known operation.
        return (st_get == 405 and body_ok and st_put_raw == 405 and exec_ok), \
            f"GET-transfer={st_get} PUT={st_put_raw} /api/v1/execute={st_unknown}"

    def d_extra_params():
        st1, _, _ = request(s.port, "GET", "/api/v1/document?transferId=x&junk=1", token=s.token, origin=s.origin)
        st2, _, _ = request(s.port, "GET", "/api/v1/file?name=ag0-x.txt&junk=1", token=s.token, origin=s.origin)
        st3, _, _ = request(s.port, "GET", "/api/v1/document", token=s.token, origin=s.origin)
        ok = st1 == 400 and st2 == 400 and st3 == 400
        return ok, f"extra/missing query params -> {st1}/{st2}/{st3} (expect 400)"

    def missing_cl():
        # Raw HTTP request without Content-Length: rejected as bad request.
        import socket
        payload = (
            "POST /api/v1/save HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{s.port}\r\nOrigin: {s.origin}\r\n"
            f"X-AG0-Session: {s.token}\r\nContent-Type: application/json\r\n\r\n"
        ).encode("ascii")
        with socket.create_connection(("127.0.0.1", s.port), timeout=10) as sock:
            sock.sendall(payload)
            first = sock.recv(2048).split(b"\r\n", 1)[0]
        return b"400" in first, f"status line: {first.decode(errors='replace')}"

    def d14_unsupported_methods():
        # Correction F-C: every method goes through the service guards; no
        # framework 501 short-circuit.  Known operations answer 401 first
        # when unauthenticated and 405 after auth; unknown paths 404; and an
        # unsupported verb carrying a body is answered with a clean close.
        import http.client
        import socket

        def call(method, path, *, token=True, origin=None, body=None):
            conn = http.client.HTTPConnection("127.0.0.1", s.port, timeout=8)
            try:
                headers = {"Origin": origin if origin is not None else s.origin}
                if token:
                    headers["X-AG0-Session"] = s.token
                if body is not None:
                    headers["Content-Type"] = "application/json"
                conn.request(method, path, body=body, headers=headers)
                resp = conn.getresponse()
                payload = resp.read()
                try:
                    err = json_of(payload).get("error")
                except Exception:
                    err = None
                return resp.status, err
            finally:
                conn.close()

        cases = [
            (("PUT", "/api/v1/save", {"body": '{"version":1}'}), (405, "method-not-allowed")),
            (("PUT", "/api/v1/save", {"token": False, "body": '{"version":1}'}), (401, "unauthorized")),
            (("PUT", "/api/v1/transfer", {"body": '{"version":1}'}), (405, "method-not-allowed")),
            (("DELETE", "/api/v1/document?transferId=tf03", {}), (405, "method-not-allowed")),
            (("OPTIONS", "/api/v1/file?name=ag0-rt-02-crlf.txt", {}), (405, "method-not-allowed")),
            (("PATCH", "/api/v1/unknown-op", {"body": '{"version":1}'}), (404, "not-found")),
            (("TRACE", "/api/v1/whatever", {"token": False}), (401, "unauthorized")),
            (("PUT", "/config.json", {"token": False}), (405, "method-not-allowed")),
            (("PUT", "/", {"token": False}), (405, "method-not-allowed")),
            (("PUT", "/nope", {"token": False}), (404, "not-found")),
            (("PUT", "/api/v1/save", {"origin": PEER, "body": '{"version":1}'}), (403, "forbidden")),
        ]
        fails = []
        seen_statuses = []
        for args, want in cases:
            method, path = args[0], args[1]
            got = call(method, path, **args[2])
            seen_statuses.append(got[0])
            if got != want:
                fails.append(f"{method} {path} -> {got[0]}/{got[1]} want {want[0]}/{want[1]}")
        if 501 in seen_statuses:
            fails.append("501 surfaced")
        body = b'{"version":1,"pad":"' + b"P" * 4096 + b'"}'
        head = (f"PUT /api/v1/save HTTP/1.1\r\nHost: 127.0.0.1:{s.port}\r\nOrigin: {s.origin}\r\n"
                f"X-AG0-Session: {s.token}\r\nContent-Type: application/json\r\n"
                f"Content-Length: {len(body)}\r\n\r\n").encode("ascii") + body
        data = b""
        outcome = "ok"
        try:
            with socket.create_connection(("127.0.0.1", s.port), timeout=8) as sock:
                sock.sendall(head)
                while True:
                    d = sock.recv(65536)
                    if not d:
                        break
                    data += d
        except OSError as exc:
            outcome = f"reset {exc.__class__.__name__}: {exc}"
        raw_clean = (outcome == "ok" and data.startswith(b"HTTP/1.1 405")
                     and b"connection: close" in data.lower())
        if not raw_clean:
            fails.append(f"raw PUT+body: {outcome}/{data[:40].decode(errors='replace')!r}")
        st_after, _, _ = request(s.port, "GET", "/config.json")
        ok = not fails and st_after == 200
        return ok, (f"violations: {fails or 'none'}; follow-up GET /config.json={st_after}; "
                    f"raw PUT-with-body answered cleanly ({outcome})")

    return [
        ("C1 /config.json shape (version/mode=python/peerOrigin/sessionToken, no CORS)", c1_config),
        ("C2 Host header must be exact loopback (API/static/POST all 403)", c2_host_mismatch),
        ("C3 API requires per-run X-AG0-Session (401 otherwise)", c3_token_required),
        ("C4 Origin defenses: POST needs exact shell origin; wrong origin 403", c4_origin),
        ("C5 no CORS headers on API/config responses", c5_no_cors_all),
        ("D-extra strict query parameters (400)", d_extra_params),
        ("D-405 method and unknown-route JSON errors; /api/v1/execute absent (no 501)", d7_405_and_501),
        ("D-framing missing Content-Length on POST -> 400", missing_cl),
        ("D14 unsupported methods pass guards: 401 before auth, 405 after, unknown paths 404, no 501 (F-C)", d14_unsupported_methods),
    ]


def raw_put(port, token, origin):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    conn.putrequest("PUT", "/api/v1/save", skip_host=False)
    conn.putheader("Host", f"127.0.0.1:{port}")
    conn.putheader("Origin", origin)
    conn.putheader("X-AG0-Session", token)
    conn.endheaders()
    try:
        resp = conn.getresponse()
        resp.read()
        return resp.status
    except (http.client.HTTPException, OSError):
        return 0
    finally:
        conn.close()


def make_transfer_checks(s):
    def t1_happy():
        body = {"version": 1, "transferId": "tf03", "document": make_doc()}
        st, hdrs, payload = request(s.port, "POST", "/api/v1/transfer", body=body, token=s.token, origin=s.origin)
        obj = json_of(payload)
        doc = obj.get("document", {})
        raw = base64.b64decode(doc.get("bytesBase64", ""))
        ok = (st == 200 and obj.get("version") == 1 and obj.get("status") == "committed"
              and obj.get("transferId") == "tf03" and sha256(raw) == TF03_SHA
              and doc.get("id") == "ag0-document" and doc.get("lineEndings") == "lf"
              and doc.get("dirty") is False and "application/json" in hdrs.get("content-type", ""))
        return ok, f"committed tf03, bytes sha256 matches AG0-TF-03 ({st})"

    def t2_get_same():
        st, _, payload = request(s.port, "GET", "/api/v1/document?transferId=tf03", token=s.token, origin=s.origin)
        st_post, _, post_payload = request(s.port, "POST", "/api/v1/transfer",
                                           body={"version": 1, "transferId": "tf03", "document": make_doc()},
                                           token=s.token, origin=s.origin)
        ok = st == 200 and st_post == 200 and payload == post_payload
        return ok, f"GET record byte-identical to retry/POST record ({st})"

    def t4_conflict():
        doc2 = make_doc(bytesBase64=base64.b64encode(b"different").decode("ascii"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "tf03", "document": doc2},
                                 token=s.token, origin=s.origin)
        ok = st == 409 and json_of(payload) == {"error": "conflict"}
        return ok, f"different data for committed id -> {st} {payload.decode()}"

    def t5_missing():
        st, _, payload = request(s.port, "GET", "/api/v1/document?transferId=absent", token=s.token, origin=s.origin)
        ok = st == 404 and json_of(payload) == {"error": "not-found"}
        return ok, f"unknown transferId -> {st} {payload.decode()}"

    bad_cases = {
        "bad-id-chars": make_doc(id="bad id"),
        "bad-id-traversal": make_doc(id="../x"),
        "id-too-long": make_doc(id="z" * 65),
        "revision-zero": make_doc(revision=0),
        "revision-negative": make_doc(revision=-3),
        "revision-bool": make_doc(revision=True),
        "revision-float": make_doc(revision=1.5),
        "revision-above-safe": make_doc(revision=2 ** 53),
        "revision-huge": make_doc(revision=10 ** 30),
        "format-empty": make_doc(format=""),
        "format-bad": make_doc(format="md*!"),
        "encoding-ascii": make_doc(encoding="ascii"),
        "line-endings-bad": make_doc(lineEndings="crlf2"),
        "line-endings-null": make_doc(lineEndings=None),
        "dirty-string": make_doc(dirty="true"),
        "bytes-non-base64": make_doc(bytesBase64="!!!!"),
        "bytes-non-utf8": make_doc(raw=b"\xff\xfe\x00"),
        "missing-key": {k: v for k, v in make_doc().items() if k != "bytesBase64"},
        "extra-key": dict(make_doc(), extra=1),
        "doc-null": None,
        "doc-list": [],
    }

    def t6_bad_docs():
        fails = []
        for tag, doc in bad_cases.items():
            body = {"version": 1, "transferId": "bad-doc-probe", "document": doc}
            st, _, payload = request(s.port, "POST", "/api/v1/transfer", body=body, token=s.token, origin=s.origin)
            err = json_of(payload).get("error") if payload else None
            if st != 400 or err != "bad-request":
                fails.append(f"{tag}->{st}/{err}")
        # The probe id must not have been created by any rejected attempt.
        st_get, _, _ = request(s.port, "GET", "/api/v1/document?transferId=bad-doc-probe",
                               token=s.token, origin=s.origin)
        # Contract v2: the top valid revision is exactly 2**53 - 1 (JS safe max).
        st_edge, _, p_edge = request(s.port, "POST", "/api/v1/transfer",
                                     body={"version": 1, "transferId": "edge-rev",
                                           "document": make_doc(raw=b"edge", revision=2 ** 53 - 1)},
                                     token=s.token, origin=s.origin)
        ok = not fails and st_get == 404 and st_edge == 200 and json_of(p_edge)["status"] == "committed"
        return ok, (f"{len(bad_cases)} invalid documents; violations: {fails or 'none'}; "
                    f"probe id absent: {st_get == 404}; revision 2**53-1 commits: {st_edge == 200}")

    def t7_framing():
        results = []
        big = json.dumps({"version": 1, "transferId": "big", "document": make_doc(),
                          "pad": "A" * (MAX_BODY + 10)}).encode("ascii")
        st, _, payload = request(s.port, "POST", "/api/v1/transfer", raw=big, token=s.token, origin=s.origin)
        results.append((st == 413 and json_of(payload) == {"error": "too-large"}, "too-large"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer", body={"version": 2, "transferId": "x"},
                                 token=s.token, origin=s.origin)
        results.append((st == 400, "version!=1"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "x", "document": make_doc(), "junk": 3},
                                 token=s.token, origin=s.origin)
        results.append((st == 400, "unknown-key"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer", raw=b"{not json", token=s.token, origin=s.origin)
        results.append((st == 400, "invalid-json"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer", body={"version": 1},
                                 token=s.token, origin=s.origin, ctype="text/plain")
        results.append((st == 415, "bad-content-type"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "bad id!", "document": make_doc()},
                                 token=s.token, origin=s.origin)
        results.append((st == 400, "bad-transfer-id"))
        st, _, payload = request(s.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "ftest", "document": make_doc(), "fault": "explode"},
                                 token=s.token, origin=s.origin)
        results.append((st == 400, "bad-fault"))
        bad = [label for ok_label, label in [(r[0], r[1]) for r in results] if not ok_label]
        st_after, _, _ = request(s.port, "GET", "/api/v1/document?transferId=ftest", token=s.token, origin=s.origin)
        return not bad and st_after == 404, f"framing violations: {bad or 'none'}"

    def t8_defer():
        st, _, payload = request(s.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "defer1", "document": make_doc(raw=b"deferred"),
                                       "fault": "defer"},
                                 token=s.token, origin=s.origin)
        obj = json_of(payload)
        ok_pending = st == 202 and obj == {"version": 1, "status": "pending", "transferId": "defer1"}
        st2, _, p2 = request(s.port, "GET", "/api/v1/document?transferId=defer1", token=s.token, origin=s.origin)
        ok_hidden = st2 == 404 and json_of(p2) == {"error": "not-found"}
        st3, _, _ = request(s.port, "POST", "/api/v1/transfer",
                            body={"version": 1, "transferId": "defer1", "document": make_doc(raw=b"different"),
                                  "fault": "defer"},
                            token=s.token, origin=s.origin)
        ok_pending_conflict = st3 == 409
        st4, _, p4 = request(s.port, "POST", "/api/v1/transfer",
                             body={"version": 1, "transferId": "defer1", "document": make_doc(raw=b"deferred")},
                             token=s.token, origin=s.origin)
        ok_commit = st4 == 200 and json_of(p4)["status"] == "committed"
        st5, _, p5 = request(s.port, "GET", "/api/v1/document?transferId=defer1", token=s.token, origin=s.origin)
        ok_after = st5 == 200 and p5 == p4
        return (ok_pending and ok_hidden and ok_pending_conflict and ok_commit and ok_after), \
            f"defer 202/hidden/conflict/commit/replay: {st}/{st2}/{st3}/{st4}/{st5}"

    def t9_drop_ack():
        body = {"version": 1, "transferId": "dropped1", "document": make_doc(raw=b"acked-into-the-void"),
                "fault": "drop-ack"}
        retry_body = {"version": 1, "transferId": "dropped1", "document": make_doc(raw=b"acked-into-the-void")}
        conn = http.client.HTTPConnection("127.0.0.1", s.port, timeout=10)
        data = json.dumps(body).encode("ascii")
        got_response = False
        try:
            conn.request("POST", "/api/v1/transfer", body=data,
                         headers={"Content-Type": "application/json",
                                  "Origin": s.origin, "X-AG0-Session": s.token})
            resp = conn.getresponse()
            resp.read()
            got_response = True
        except (http.client.HTTPException, OSError):
            pass
        finally:
            conn.close()
        if got_response:
            return False, "drop-ack still returned a response"
        st_get, _, p_get = request(s.port, "GET", "/api/v1/document?transferId=dropped1", token=s.token, origin=s.origin)
        st_retry, _, p_retry = request(s.port, "POST", "/api/v1/transfer", body=retry_body, token=s.token, origin=s.origin)
        obj = json_of(p_retry)
        state = json_of(open(os.path.join(s.workspace, STATE_NAME), "rb").read())
        entries = state["transfers"]
        one_entry = entries.get("dropped1", {}).get("status") == "committed"
        ok = (st_get == 200 and st_retry == 200 and p_retry == p_get
              and obj["status"] == "committed" and one_entry)
        return ok, (f"no ack; durable commit visible (GET {st_get}); retry replayed identical record ({st_retry}); "
                    f"single committed entry; total entries={len(entries)}")

    def t10_oversize_raw_socket():
        # Correction F1 (Windows reset): declared length just over 128 KiB,
        # body written in staggered chunks so a service that closes without
        # reading always races the sender.  Expect a clean 413 that also
        # announces Connection: close, then an orderly FIN (no reset).
        import socket
        body = json.dumps({"version": 1, "transferId": "big-raw", "document": make_doc(raw=b"x" * 8),
                           "pad": "A" * (MAX_BODY + 100)}).encode("ascii")
        head = (f"POST /api/v1/transfer HTTP/1.1\r\nHost: 127.0.0.1:{s.port}\r\nOrigin: {s.origin}\r\n"
                f"X-AG0-Session: {s.token}\r\nContent-Type: application/json\r\n"
                f"Content-Length: {len(body)}\r\n\r\n").encode("ascii")
        chunks = []
        outcome = "ok"
        try:
            with socket.create_connection(("127.0.0.1", s.port), timeout=8) as sock:
                sock.sendall(head + body[:96 * 1024])
                time.sleep(0.4)          # an unread-body close lands here
                sock.sendall(body[96 * 1024:])
                while True:
                    try:
                        d = sock.recv(65536)
                    except ConnectionError as exc:
                        chunks.append(b"")
                        outcome = f"reset {exc.__class__.__name__}: {exc}"
                        break
                    if not d:
                        break
                    chunks.append(d)
        except OSError as exc:
            outcome = f"send/recv error {exc.__class__.__name__}: {exc}"
        data = b"".join(chunks)
        first = data.split(b"\r\n", 1)[0].decode(errors="replace")
        clean_413 = outcome == "ok" and data.startswith(b"HTTP/1.1 413") and b"connection: close" in data.lower()
        st_after, _, _ = request(s.port, "GET", "/api/v1/document?transferId=big-raw", token=s.token, origin=s.origin)
        ok = clean_413 and st_after == 404
        return ok, f"{outcome}; status line: {first!r}; oversized transfer not persisted: {st_after == 404}"

    def t11_close_announce_and_followup():
        # Correction F2: an error response that closes the socket must emit
        # Connection: close (raw-socket FIN, not a reset) and a client that
        # honours it must get a successful follow-up request answered.
        import socket
        body = json.dumps({"version": 1, "name": "../x.txt", "bytesBase64": "eA=="}).encode("ascii")
        req = (f"POST /api/v1/save HTTP/1.1\r\nHost: 127.0.0.1:{s.port}\r\nOrigin: {s.origin}\r\n"
               f"X-AG0-Session: {s.token}\r\nContent-Type: application/json\r\n"
               f"Content-Length: {len(body)}\r\n\r\n").encode("ascii") + body
        data = b""
        outcome = "ok"
        with socket.create_connection(("127.0.0.1", s.port), timeout=8) as sock:
            sock.sendall(req)
            try:
                while True:
                    d = sock.recv(65536)
                    if not d:
                        break
                    data += d
            except ConnectionError as exc:
                outcome = f"reset {exc.__class__.__name__}: {exc}"
        raw_clean_close = outcome == "ok" and data.startswith(b"HTTP/1.1 400") and b"connection: close" in data.lower()
        conn = http.client.HTTPConnection("127.0.0.1", s.port, timeout=8)
        reuse_status = 0
        try:
            conn.request("POST", "/api/v1/save", body=req.split(b"\r\n\r\n", 1)[1],
                         headers={"Content-Type": "application/json", "Origin": s.origin,
                                  "X-AG0-Session": s.token})
            r1 = conn.getresponse()
            r1.read()
            announced_close = (r1.getheader("Connection") or "").lower() == "close"
            conn.request("GET", "/config.json")
            r2 = conn.getresponse()
            r2.read()
            reuse_status = r2.status
        except (http.client.HTTPException, OSError) as exc:
            announced_close = False
            reuse_status = -1
            outcome = f"{outcome}; reuse exception {exc.__class__.__name__}: {exc}"
        finally:
            conn.close()
        ok = raw_clean_close and announced_close and reuse_status == 200
        return ok, f"raw {outcome}; close-announced={announced_close}; follow-up after explicit close={reuse_status}"

    def t12_keepalive_success_path():
        # Preserved behavior guard: ordinary successful requests remain on
        # one keep-alive connection and do not announce close.
        conn = http.client.HTTPConnection("127.0.0.1", s.port, timeout=8)
        try:
            conn.request("GET", "/config.json")
            r1 = conn.getresponse()
            p1 = r1.read()
            conn.request("GET", "/config.json")
            r2 = conn.getresponse()
            p2 = r2.read()
        finally:
            conn.close()
        ok = (r1.status == 200 and r2.status == 200 and p1 == p2
              and (r1.getheader("Connection") or "").lower() != "close")
        return ok, f"two same-socket GETs -> {r1.status}/{r2.status}, connection unchanged, no close header"

    def t13_reserved_transfer_ids():
        # Correction F3: __proto__ / constructor / prototype are reserved and
        # refused on POST /api/v1/transfer and GET /api/v1/document, like the
        # Node service.  Ordinary ids must still commit.
        import socket  # noqa: F401  (kept symmetric with other raw checks; unused)
        fails = []
        for tid in ("__proto__", "constructor", "prototype"):
            st_post, _, p_post = request(s.port, "POST", "/api/v1/transfer",
                                         body={"version": 1, "transferId": tid, "document": make_doc(raw=b"reserved")},
                                         token=s.token, origin=s.origin)
            st_get, _, p_get = request(s.port, "GET", f"/api/v1/document?transferId={tid}",
                                       token=s.token, origin=s.origin)
            if st_post != 400 or json_of(p_post).get("error") != "bad-request":
                fails.append(f"POST {tid}->{st_post}")
            if st_get != 400 or json_of(p_get).get("error") != "bad-request":
                fails.append(f"GET {tid}->{st_get}")
        with open(os.path.join(s.workspace, STATE_NAME), "rb") as fh:
            state = json_of(fh.read())
        leaked = [tid for tid in ("__proto__", "constructor", "prototype") if tid in state["transfers"]]
        st_ok, _, p_ok = request(s.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "proto-adjacent", "document": make_doc(raw=b"fine")},
                                 token=s.token, origin=s.origin)
        ok = not fails and not leaked and st_ok == 200 and json_of(p_ok)["status"] == "committed"
        return ok, f"violations: {fails or 'none'}; persisted reserved ids: {leaked or 'none'}; control id commits: {st_ok == 200}"

    return [
        ("D1 POST transfer AG0-TF-03 -> 200 committed, bytes/metadata preserved", t1_happy),
        ("D2/D3 GET document = committed record, idempotent retry byte-identical", t2_get_same),
        ("D4 same transferId different data -> 409 {error:conflict}", t4_conflict),
        ("D5 unknown transferId -> 404 {error:not-found}", t5_missing),
        ("D6 document validation matrix -> 400, nothing persisted", t6_bad_docs),
        ("D7 body framing: 413 over 128KiB, 415, invalid JSON/version/keys/fault -> 400", t7_framing),
        ("D8 fault defer -> 202 pending (hidden from GET), retry commits once", t8_defer),
        ("D9 fault drop-ack -> no ack, durable commit, retry replays same record", t9_drop_ack),
        ("D10 oversized declared body (just over 128 KiB, raw socket) -> clean 413 + FIN (F1)", t10_oversize_raw_socket),
        ("D11 error close announces Connection: close; follow-up after close succeeds (F2)", t11_close_announce_and_followup),
        ("D12 ordinary keep-alive success path reused on one socket, no close header (F2 guard)", t12_keepalive_success_path),
        ("D13 reserved transferIds __proto__/constructor/prototype refused on POST+GET (F3)", t13_reserved_transfer_ids),
    ]


def make_save_checks(s):
    saved_names = ["ag0-rt-02-crlf.txt"]

    def e1_save_crlf():
        st, _, payload = request(s.port, "POST", "/api/v1/save",
                                 body={"version": 1, "name": "ag0-rt-02-crlf.txt",
                                       "bytesBase64": base64.b64encode(RT02).decode("ascii")},
                                 token=s.token, origin=s.origin)
        obj = json_of(payload)
        with open(os.path.join(s.workspace, "ag0-rt-02-crlf.txt"), "rb") as fh:
            on_disk = fh.read()
        ok = (st == 200 and obj == {"version": 1, "status": "saved", "name": "ag0-rt-02-crlf.txt"}
              and on_disk == RT02 and sha256(on_disk) == RT02_SHA)
        return ok, f"save {st}; on-disk sha256 matches AG0-RT-02 CRLF fixture"

    def e2_get_file():
        st, _, payload = request(s.port, "GET", "/api/v1/file?name=ag0-rt-02-crlf.txt", token=s.token, origin=s.origin)
        obj = json_of(payload)
        raw = base64.b64decode(obj.get("bytesBase64", ""))
        ok = st == 200 and obj.get("version") == 1 and obj.get("name") == "ag0-rt-02-crlf.txt" and raw == RT02
        return ok, f"GET file {st}; bytes identical to saved CRLF"

    def e3_resave():
        data = b"alpha\r\nbeta gamma\r\n"
        st, _, _ = request(s.port, "POST", "/api/v1/save",
                           body={"version": 1, "name": "ag0-rt-02-crlf.txt",
                                 "bytesBase64": base64.b64encode(data).decode("ascii")},
                           token=s.token, origin=s.origin)
        st2, _, payload = request(s.port, "GET", "/api/v1/file?name=ag0-rt-02-crlf.txt", token=s.token, origin=s.origin)
        with open(os.path.join(s.workspace, "ag0-rt-02-crlf.txt"), "rb") as fh:
            on_disk = fh.read()
        leftover = [n for n in os.listdir(s.workspace) if n.startswith(".ag0-tmp-")]
        ok = st == 200 and st2 == 200 and base64.b64decode(json_of(payload)["bytesBase64"]) == data \
            and on_disk == data and not leftover
        return ok, f"atomic re-save {st}; no temp files left: {leftover or 'none'}"

    bad_names = ["evil.txt", "ag0-x.exe", "../ag0-a.txt", "ag0-a..b.txt", "ag0-a/b.txt",
                 "ag0-a\\b.txt", "ag0-.txt", "ag0-", "ag0-a.TXT", "ag0-a.txt ", STATE_NAME,
                 ".ag0-hidden", "ag0-tab\tname.txt", "ag0-a.b.txt"]

    def e4_bad_names():
        fails = []
        for name in bad_names:
            enc = urllib.parse.quote(name, safe="")
            st_post, _, _ = request(s.port, "POST", "/api/v1/save",
                                    body={"version": 1, "name": name, "bytesBase64": "eA=="},
                                    token=s.token, origin=s.origin)
            st_get, _, _ = request(s.port, "GET", f"/api/v1/file?name={enc}", token=s.token, origin=s.origin)
            if st_post != 400 or st_get != 400:
                fails.append(f"{name!r}:{st_post}/{st_get}")
        # Contract v2 positive control: the stem charset is [A-Za-z0-9_-] with
        # no length cap (same as the Node service), so a long plain stem saves.
        long_name = "ag0-" + "z" * 100 + ".txt"
        st_long, _, _ = request(s.port, "POST", "/api/v1/save",
                                body={"version": 1, "name": long_name, "bytesBase64": "eA=="},
                                token=s.token, origin=s.origin)
        if st_long != 200:
            fails.append(f"long-plain-stem:{st_long}")
        created = [n for n in os.listdir(s.workspace)
                   if n not in saved_names + [STATE_NAME, long_name] and not n.startswith(".ag0-tmp-")]
        return not fails and not created, f"violations: {fails or 'none'}; unexpected files: {created or 'none'}"

    def e5_fail_save_existing():
        st, _, payload = request(s.port, "POST", "/api/v1/save",
                                 body={"version": 1, "name": "ag0-rt-02-crlf.txt",
                                       "bytesBase64": base64.b64encode(b"SHOULD-NOT-LAND").decode("ascii"),
                                       "fault": "fail-save"},
                                 token=s.token, origin=s.origin)
        obj = json_of(payload)
        with open(os.path.join(s.workspace, "ag0-rt-02-crlf.txt"), "rb") as fh:
            intact = fh.read() == b"alpha\r\nbeta gamma\r\n"
        st_new, _, _ = request(s.port, "POST", "/api/v1/save",
                               body={"version": 1, "name": "ag0-new-fail.txt",
                                     "bytesBase64": "eA==", "fault": "fail-save"},
                               token=s.token, origin=s.origin)
        no_file = not os.path.lexists(os.path.join(s.workspace, "ag0-new-fail.txt"))
        leftovers = [n for n in os.listdir(s.workspace) if n.startswith(".ag0-tmp-")]
        ok = st == 503 and obj == {"error": "save-failed"} and intact and st_new == 503 and no_file and not leftovers
        return ok, f"fail-save {st} exact body; original intact={intact}; new file absent={no_file}; temps={leftovers or 'none'}"

    def make_link(path, target, directory):
        try:
            os.symlink(target, path, target_is_directory=True)
            return "symlink"
        except OSError:
            if os.name == "nt" and directory:
                r = subprocess.run(["cmd", "/c", "mklink", "/J", path, target],
                                   capture_output=True, timeout=20)
                if r.returncode == 0 and os.path.lexists(path):
                    return "junction"
            raise Skipped(f"cannot create link/reparse point here: {target!r}")

    def e6_link_target():
        outside = os.path.join(SCRATCH, "e6-outside")
        os.makedirs(outside, exist_ok=True)
        with open(os.path.join(outside, "victim.txt"), "wb") as fh:
            fh.write(b"outside")
        link_file = os.path.join(s.workspace, "ag0-link.txt")
        kind = None
        try:
            try:
                os.symlink(os.path.join(outside, "victim.txt"), link_file)
                kind = "symlink"
            except OSError:
                raise
        except OSError:
            if os.name == "nt":
                r = subprocess.run(["cmd", "/c", "mklink", "/J", link_file, outside],
                                   capture_output=True, timeout=20)
                if r.returncode == 0 and os.path.lexists(link_file):
                    kind = "junction"
            if kind is None:
                raise Skipped("symlink/junction creation unavailable (privileges)")
        st_post, _, p_post = request(s.port, "POST", "/api/v1/save",
                                     body={"version": 1, "name": "ag0-link.txt", "bytesBase64": "eA=="},
                                     token=s.token, origin=s.origin)
        st_get, _, _ = request(s.port, "GET", "/api/v1/file?name=ag0-link.txt", token=s.token, origin=s.origin)
        victim = open(os.path.join(outside, "victim.txt"), "rb").read()
        try:
            os.unlink(link_file)
        except OSError:
            saved_names.append("ag0-link.txt")
        ok = st_post == 403 and st_get == 403 and victim == b"outside"
        return ok, f"{kind} target rejected: save={st_post} read={st_get}; outside bytes untouched"

    def e7_link_workspace_root():
        real = os.path.join(SCRATCH, "e7-real")
        os.makedirs(real, exist_ok=True)
        link = os.path.join(SCRATCH, "e7-link")
        try:
            os.symlink(real, link, target_is_directory=True)
        except OSError:
            if os.name == "nt":
                r = subprocess.run(["cmd", "/c", "mklink", "/J", link, real], capture_output=True, timeout=20)
                if r.returncode != 0 or not os.path.lexists(link):
                    raise Skipped("cannot create directory link for root test")
            else:
                raise Skipped("cannot create directory link for root test")
        r = run_cli(["--workspace", link, "--peer-origin", PEER])
        try:
            os.unlink(link)
        except OSError:
            pass
        return r.returncode == 2 and not r.stdout.strip(), f"link root start rc={r.returncode}"

    def e9_no_state_over_http():
        enc = urllib.parse.quote(STATE_NAME, safe="")
        st_get, _, p_get = request(s.port, "GET", f"/api/v1/file?name={enc}", token=s.token, origin=s.origin)
        st_post, _, _ = request(s.port, "POST", "/api/v1/save",
                                body={"version": 1, "name": STATE_NAME, "bytesBase64": "eA=="},
                                token=s.token, origin=s.origin)
        ok = st_get == 400 and st_post == 400
        return ok, f"hidden state name via API -> get {st_get}, save {st_post} (expect 400)"

    def e10_unknown_file():
        st, _, payload = request(s.port, "GET", "/api/v1/file?name=ag0-absent.txt", token=s.token, origin=s.origin)
        ok = st == 404 and json_of(payload) == {"error": "not-found"}
        return ok, f"missing file -> {st} {payload.decode()}"

    def e11_save_utf8():
        # Correction F-D: save bytes must decode as UTF-8 before any
        # replacement (contract "UTF-8 bytes"; matches the service's own
        # transfer path and the Node service).  A refusal must not create a
        # file and must not alter existing workspace data.
        bad_b64 = base64.b64encode(b"\xff\xfe\x41\x80").decode("ascii")
        st_bad, _, p_bad = request(s.port, "POST", "/api/v1/save",
                                   body={"version": 1, "name": "ag0-badutf8.txt", "bytesBase64": bad_b64},
                                   token=s.token, origin=s.origin)
        obj_bad = json_of(p_bad)
        absent = not os.path.lexists(os.path.join(s.workspace, "ag0-badutf8.txt"))
        st_clobber, _, _ = request(s.port, "POST", "/api/v1/save",
                                   body={"version": 1, "name": "ag0-rt-02-crlf.txt", "bytesBase64": bad_b64},
                                   token=s.token, origin=s.origin)
        with open(os.path.join(s.workspace, "ag0-rt-02-crlf.txt"), "rb") as fh:
            intact = fh.read() == b"alpha\r\nbeta gamma\r\n"  # bytes committed by e3_resave
        uni = "héllo \u2192 漢字\r\n".encode("utf-8")
        st_uni, _, _ = request(s.port, "POST", "/api/v1/save",
                               body={"version": 1, "name": "ag0-utf8-ok.txt",
                                     "bytesBase64": base64.b64encode(uni).decode("ascii")},
                               token=s.token, origin=s.origin)
        st_get, _, p_get = request(s.port, "GET", "/api/v1/file?name=ag0-utf8-ok.txt",
                                   token=s.token, origin=s.origin)
        try:
            roundtrip = base64.b64decode(json_of(p_get)["bytesBase64"]) == uni
        except Exception:
            roundtrip = False
        saved_names.append("ag0-utf8-ok.txt")
        leftovers = [n for n in os.listdir(s.workspace) if n.startswith(".ag0-tmp-")]
        ok = (st_bad == 400 and obj_bad.get("error") == "bad-request" and absent
              and st_clobber == 400 and intact and st_uni == 200 and st_get == 200
              and roundtrip and not leftovers)
        return ok, (f"non-UTF-8 save={st_bad} {obj_bad.get('error')}; file absent={absent}; "
                    f"clobber attempt={st_clobber}, original intact={intact}; "
                    f"valid UTF-8 (incl. CRLF+multibyte) saves+reloads={st_uni}/{st_get} rt={roundtrip}; "
                    f"temps={leftovers or 'none'}")

    return [
        ("E1 POST save AG0-RT-02 CRLF -> 200 saved; on-disk bytes exact", e1_save_crlf),
        ("E2 GET file returns identical bytes", e2_get_file),
        ("E3 re-save replaces atomically; no temp leftovers", e3_resave),
        ("E4 invalid/unsafe names rejected 400 (save and read)", e4_bad_names),
        ("E5 fault fail-save -> 503 exact body; originals intact; no partial write", e5_fail_save_existing),
        ("E6 symlink/junction file target -> 403, outside untouched", e6_link_target),
        ("E7 symlink/junction workspace root -> start refused (exit 2)", e7_link_workspace_root),
        ("E8 reserved hidden state name not reachable over API", e9_no_state_over_http),
        ("E9 GET unknown file -> 404 {error:not-found}", e10_unknown_file),
        ("E10 save payload validated as UTF-8 before replacement; refusals change nothing (F-D)", e11_save_utf8),
    ]


def make_static_checks(stub_dir):
    def s1_shell_stub():
        d = os.path.join(SCRATCH, "shell-stub")
        os.makedirs(d, exist_ok=True)
        ws = os.path.join(SCRATCH, "ws-shell")
        os.makedirs(ws, exist_ok=True)
        with open(os.path.join(d, "index.html"), "wb") as fh:
            fh.write(b"<!doctype html><title>AG0</title>")
        with open(os.path.join(d, "app.js"), "wb") as fh:
            fh.write(b"console.log('ag0');")
        srv = Server("shell-stub", ws,
                     env={"AG0_SHELL_DIR": d, "AG0_EXIT_ON_STDIN_CLOSE": "1"})
        try:
            st1, h1, p1 = request(srv.port, "GET", "/")
            st2, h2, p2 = request(srv.port, "GET", "/app.js")
            st3, h3, _ = request(srv.port, "HEAD", "/")
            head_body = b""
            st4, _, p4 = request(srv.port, "GET", "/nothing.xyz")
            ok = (st1 == 200 and p1 == b"<!doctype html><title>AG0</title>"
                  and "text/html" in h1.get("content-type", "")
                  and st2 == 200 and p2 == b"console.log('ag0');"
                  and "text/javascript" in h2.get("content-type", "")
                  and st3 == 200 and h3.get("content-length") == str(len(p1))
                  and st4 == 404 and json_of(p4) == {"error": "not-found"})
            return ok, f"stub shell served at / and /app.js; HEAD len ok; unknown {st4}"
        finally:
            rc = srv.graceful_stop()

    def s2_neighbor_shell_404():
        # Without the override the server must target prototypes/ag0/shell/.
        # While the shell worker has not landed the files, the contract-
        # defined answer is 404 {error:not-found}; once present, 200.
        d = os.path.join(REPO_ROOT, "prototypes", "ag0", "shell")
        exists = os.path.isfile(os.path.join(d, "index.html")) and os.path.isfile(os.path.join(d, "app.js"))
        ws = os.path.join(SCRATCH, "ws-neighbor")
        os.makedirs(ws, exist_ok=True)
        srv = Server("neighbor", ws)
        try:
            st1, _, p1 = request(srv.port, "GET", "/")
            st2, _, _ = request(srv.port, "GET", "/app.js")
            if exists:
                return st1 == 200 and st2 == 200, f"real shell present: /={st1} app.js={st2}"
            return st1 == 404 and json_of(p1) == {"error": "not-found"} and st2 == 404, \
                "shell files absent (other worker pending): 404 not-found as designed"
        finally:
            srv.graceful_stop()

    def s3_stdin_close():
        ws = os.path.join(SCRATCH, "ws-stdin")
        os.makedirs(ws, exist_ok=True)
        srv = Server("stdin-close", ws, env={"AG0_EXIT_ON_STDIN_CLOSE": "1"})
        try:
            srv.p.stdin.close()
            rc = srv.p.wait(timeout=10) if _wait(srv.p, 10) else None
            stdout_rest = srv.p.stdout.read()
            srv.logfile.close()
            ok = rc == 0 and stdout_rest == b""
            return ok, f"exit on stdin EOF rc={rc}, extra stdout {len(stdout_rest)} bytes"
        finally:
            if srv.p.poll() is None:
                srv.exit_now()

    return [
        ("B1 shell index.html/app.js served from shell dir (stub) at / and /app.js", s1_shell_stub),
        ("B2 neighboring prototypes/ag0/shell target (404 until shell worker lands)", s2_neighbor_shell_404),
        ("B3 AG0_EXIT_ON_STDIN_CLOSE=1 exits cleanly on stdin EOF (exit 0)", s3_stdin_close),
    ]


def make_persistence_checks():
    def f1_concurrent():
        ws = os.path.join(SCRATCH, "ws-conc")
        os.makedirs(ws, exist_ok=True)
        srv = Server("conc", ws)
        try:
            docs = {f"cc{i}": make_doc(raw=f"payload {i}".encode("ascii")) for i in range(6)}
            responses = {}

            def post(tid):
                responses[tid] = request(srv.port, "POST", "/api/v1/transfer",
                                         body={"version": 1, "transferId": tid, "document": docs[tid]},
                                         token=srv.token, origin=srv.origin)

            threads = [threading.Thread(target=post, args=(tid,)) for tid in docs]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=15)
            all_ok = all(responses.get(tid, (0,))[0] == 200 for tid in docs)
            retries = {}

            def get(tid):
                retries[tid] = request(srv.port, "GET", f"/api/v1/document?transferId={tid}",
                                       token=srv.token, origin=srv.origin)

            threads = [threading.Thread(target=get, args=(tid,)) for tid in docs]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=15)
            same = all(retries[tid][2] == responses[tid][2] for tid in docs)
            return all_ok and same, f"6 concurrent transfers: all committed={all_ok}, replays identical={same}"
        finally:
            srv.graceful_stop()

    def f2_restart():
        ws = os.path.join(SCRATCH, "ws-restart")
        os.makedirs(ws, exist_ok=True)
        srv = Server("pre-restart", ws)
        commit_body = {"version": 1, "transferId": "persist1", "document": make_doc(raw=b"survive-restart")}
        st, _, p_commit = request(srv.port, "POST", "/api/v1/transfer", body=commit_body,
                                  token=srv.token, origin=srv.origin)
        request(srv.port, "POST", "/api/v1/save",
                body={"version": 1, "name": "ag0-persist.txt",
                      "bytesBase64": base64.b64encode(RT02).decode("ascii")},
                token=srv.token, origin=srv.origin)
        st_defer, _, _ = request(srv.port, "POST", "/api/v1/transfer",
                                 body={"version": 1, "transferId": "persist2",
                                       "document": make_doc(raw=b"was-pending"), "fault": "defer"},
                                 token=srv.token, origin=srv.origin)
        srv.exit_now()  # hard kill: models an abrupt restart before ack of the pending write

        srv2 = Server("post-restart", ws)
        try:
            st_get, _, p_get = request(srv2.port, "GET", "/api/v1/document?transferId=persist1",
                                       token=srv2.token, origin=srv2.origin)
            replay_same = p_get == p_commit
            st_retry, _, p_retry = request(srv2.port, "POST", "/api/v1/transfer", body=commit_body,
                                           token=srv2.token, origin=srv2.origin)
            st_pend, _, _ = request(srv2.port, "GET", "/api/v1/document?transferId=persist2",
                                    token=srv2.token, origin=srv2.origin)
            st_commit2, _, _ = request(srv2.port, "POST", "/api/v1/transfer",
                                       body={"version": 1, "transferId": "persist2",
                                             "document": make_doc(raw=b"was-pending")},
                                       token=srv2.token, origin=srv2.origin)
            st_file, _, p_file = request(srv2.port, "GET", "/api/v1/file?name=ag0-persist.txt",
                                         token=srv2.token, origin=srv2.origin)
            state = json_of(open(os.path.join(ws, STATE_NAME), "rb").read())["transfers"]
            ok = (st == 200 and st_defer == 202 and st_get == 200 and replay_same and st_retry == 200
                  and p_retry == p_commit and st_pend == 404 and st_commit2 == 200 and st_file == 200
                  and base64.b64decode(json_of(p_file)["bytesBase64"]) == RT02
                  and state["persist1"]["status"] == "committed"
                  and state["persist2"]["status"] == "committed")
            return ok, (f"hard kill after commit+save+defer: committed replay={st_retry}, "
                        f"pending hidden then committed={st_pend}->{st_commit2}, file intact={st_file}")
        finally:
            srv2.graceful_stop()

    def f3_corrupt_state():
        ws = os.path.join(SCRATCH, "ws-corrupt")
        os.makedirs(ws, exist_ok=True)
        with open(os.path.join(ws, STATE_NAME), "wb") as fh:
            fh.write(b"{oops not json")
        r = run_cli(["--workspace", ws, "--peer-origin", PEER])
        ok1 = r.returncode == 2 and not r.stdout.strip() and b"corrupt" in r.stderr.lower()
        ws2 = os.path.join(SCRATCH, "ws-state-dir")
        os.makedirs(os.path.join(ws2, STATE_NAME), exist_ok=True)
        r2 = run_cli(["--workspace", ws2, "--peer-origin", PEER])
        ok2 = r2.returncode == 2 and not r2.stdout.strip()
        return ok1 and ok2, f"corrupt JSON rc={r.returncode}; state-as-directory rc={r2.returncode} (expect 2/2, no readiness)"

    return [
        ("F1 concurrent transfers under ThreadingHTTPServer: 6 distinct commit, identical replays", f1_concurrent),
        ("F2 crash-restart durability: committed replays, file survives, pending commits once", f2_restart),
        ("F3 corrupt/non-ordinary state file -> exit 2, no readiness", f3_corrupt_state),
    ]


def make_hardening_checks():
    # Auditor follow-up corrections on cb2ba6b (non-destructive start-up probe,
    # path-component link denial, runtime root revalidation, journal bounds).

    def h1_startup_probe_nondestructive():
        ws = os.path.join(SCRATCH, "ws-probe")
        os.makedirs(ws, exist_ok=True)
        sentinel = os.path.join(ws, ".ag0-write-probe")
        with open(sentinel, "wb") as fh:
            fh.write(b"legacy sentinel bytes")
        with open(os.path.join(ws, "ag0-keep.txt"), "wb") as fh:
            fh.write(b"keep me")
        s = Server("probe-h1", ws)
        try:
            with open(sentinel, "rb") as fh:
                intact = fh.read() == b"legacy sentinel bytes"
            with open(os.path.join(ws, "ag0-keep.txt"), "rb") as fh:
                keep = fh.read() == b"keep me"
            leftovers = [n for n in os.listdir(ws) if n.startswith(".ag0-probe-")]
        finally:
            s.graceful_stop()
        ok = intact and keep and not leftovers
        return ok, (f"legacy fixed-name sentinel intact={intact}; pre-existing file intact={keep}; "
                    f"random probe leftovers: {leftovers or 'none'}")

    def h2_parent_component_link():
        base = os.path.join(SCRATCH, "h2-base")
        os.makedirs(os.path.join(base, "ws"), exist_ok=True)
        link = os.path.join(SCRATCH, "h2-link")
        kind = make_dir_link(link, base)
        try:
            try:
                cli = run_cli(["--workspace", os.path.join(link, "ws"), "--peer-origin", PEER], timeout=10)
                refused = cli.returncode == 2 and not cli.stdout.strip()
                note = f"rc={cli.returncode} err={cli.stderr.decode(errors='replace').strip()[:70]!r}"
            except subprocess.TimeoutExpired:
                refused = False
                note = "server started (still running past 10s) instead of refusing"
        finally:
            remove_dir_link(link)
        return refused, f"{kind} intermediate component in --workspace refused at start; {note}"

    def h3_root_revalidate_runtime():
        real = os.path.join(SCRATCH, "h3-root")
        os.makedirs(real, exist_ok=True)
        decoy = os.path.join(SCRATCH, "h3-decoy")
        os.makedirs(decoy, exist_ok=True)
        s = Server("h3-revalidate", real)
        try:
            os.rename(real, real + "-moved")
            try:
                kind = make_dir_link(real, decoy)
            except Skipped:
                os.rename(real + "-moved", real)
                raise
            try:
                st_save, _, p_save = request(s.port, "POST", "/api/v1/save",
                                             body={"version": 1, "name": "ag0-h3.txt", "bytesBase64": "eA=="},
                                             token=s.token, origin=s.origin)
                st_tr, _, _ = request(s.port, "POST", "/api/v1/transfer",
                                      body={"version": 1, "transferId": "h3-tr", "document": make_doc(raw=b"swap")},
                                      token=s.token, origin=s.origin)
                st_cfg, _, _ = request(s.port, "GET", "/config.json")
                wrote = [n for n in os.listdir(decoy)]
            finally:
                remove_dir_link(real)
                try:
                    os.rename(real + "-moved", real)
                except OSError:
                    pass
        except Exception:
            s.graceful_stop()
            raise
        rc = s.graceful_stop()
        ok = st_save == 403 and st_tr == 403 and st_cfg == 200 and not wrote
        return ok, (f"{kind} swapped over approved root mid-run: save={st_save} "
                    f"{p_save.decode(errors='replace')[:40]}; transfer={st_tr}; config={st_cfg} (rc={rc}); "
                    f"decoy contents: {wrote or 'none'}")

    def h4_journal_over_128kib_restart():
        ws = os.path.join(SCRATCH, "ws-journal-restart")
        os.makedirs(ws, exist_ok=True)
        s1 = Server("journal1", ws)
        statuses = {}
        try:
            for tid in ("j-big-1", "j-big-2"):
                st, _, _ = request(s1.port, "POST", "/api/v1/transfer",
                                   body={"version": 1, "transferId": tid, "document": make_doc(raw=b"x" * 75000)},
                                   token=s1.token, origin=s1.origin)
                statuses[tid] = st
            journal_bytes = os.path.getsize(os.path.join(ws, STATE_NAME))
            s1.graceful_stop()
        except Exception:
            s1.exit_now()
            raise
        ok_commit = all(v == 200 for v in statuses.values()) and journal_bytes > MAX_BODY
        s2 = Server("journal2", ws)
        try:
            st1, _, _ = request(s2.port, "GET", "/api/v1/document?transferId=j-big-1", token=s2.token, origin=s2.origin)
            st2, _, _ = request(s2.port, "GET", "/api/v1/document?transferId=j-big-2", token=s2.token, origin=s2.origin)
        finally:
            s2.graceful_stop()
        ok = ok_commit and st1 == 200 and st2 == 200
        return ok, (f"commits={statuses}; journal={journal_bytes} bytes (>128 KiB, old read bound "
                    f"MAX_BODY+1 truncated it); restart replays: {st1}/{st2}")

    def h5_journal_limit_507():
        ws = os.path.join(SCRATCH, "ws-journal-limit")
        os.makedirs(ws, exist_ok=True)
        jp = os.path.join(ws, STATE_NAME)
        rec_doc = make_doc(raw=b"y" * 75000)
        transfers = {}
        i = 0
        while True:
            transfers[f"rec{i:03d}"] = {"status": "committed", "document": rec_doc}
            payload = json.dumps({"version": 1, "transfers": transfers}, separators=(",", ":")).encode("ascii")
            if len(payload) > JOURNAL_LIMIT - 5000:
                del transfers[f"rec{i:03d}"]
                payload = json.dumps({"version": 1, "transfers": transfers}, separators=(",", ":")).encode("ascii")
                break
            i += 1
            if i > 400:
                raise Skipped("journal crafting did not converge")
        with open(jp, "wb") as fh:
            fh.write(payload)
        size_before = len(payload)
        digest_before = sha256(payload)
        s = Server("jlimit", ws)
        try:
            st_load, _, _ = request(s.port, "GET", "/api/v1/document?transferId=rec000", token=s.token, origin=s.origin)
            big_doc = make_doc(raw=b"z" * 90000, id="ag0-over-limit")
            st_new, _, p_new = request(s.port, "POST", "/api/v1/transfer",
                                       body={"version": 1, "transferId": "over-limit", "document": big_doc},
                                       token=s.token, origin=s.origin)
            obj_new = json_of(p_new) if p_new else {}
            st_retry, _, _ = request(s.port, "POST", "/api/v1/transfer",
                                     body={"version": 1, "transferId": "over-limit", "document": big_doc},
                                     token=s.token, origin=s.origin)
            st_absent, _, _ = request(s.port, "GET", "/api/v1/document?transferId=over-limit",
                                      token=s.token, origin=s.origin)
            st_defer, _, _ = request(s.port, "POST", "/api/v1/transfer",
                                     body={"version": 1, "transferId": "over-limit-2", "document": big_doc,
                                           "fault": "defer"},
                                     token=s.token, origin=s.origin)
            with open(jp, "rb") as fh:
                raw_after = fh.read()
            st_old, _, _ = request(s.port, "GET", "/api/v1/document?transferId=rec000", token=s.token, origin=s.origin)
            st_cfg, _, _ = request(s.port, "GET", "/config.json")
        finally:
            s.graceful_stop()
        ok = (st_load == 200 and st_new == 507 and obj_new.get("error") == "storage-limit"
              and st_retry == 507 and st_absent == 404 and st_defer == 507
              and len(raw_after) == size_before and sha256(raw_after) == digest_before
              and st_old == 200 and st_cfg == 200)
        return ok, (f"crafted journal={size_before} bytes ({len(transfers)} records, under 8 MiB); "
                    f"load {st_load}; commit at limit -> {st_new} {obj_new.get('error')}; "
                    f"retry {st_retry}; rejected id GET {st_absent}; defer {st_defer}; "
                    f"journal unchanged={len(raw_after) == size_before}; existing record {st_old}; config {st_cfg}")

    return [
        ("H1 start-up write probe non-destructive: legacy fixed-name sentinel and files intact (audit)",
         h1_startup_probe_nondestructive),
        ("H2 symlink/junction in an intermediate --workspace component refused at start (audit)",
         h2_parent_component_link),
        ("H3 runtime root revalidation: link swap over approved root -> API 403, decoy untouched (audit)",
         h3_root_revalidate_runtime),
        ("H4 journal over 128 KiB survives restart (read-bound fix, audit)",
         h4_journal_over_128kib_restart),
        ("H5 serialized journal capped at 8 MiB: 507 storage-limit keeps previous state intact (contract v2)",
         h5_journal_limit_507),
    ]


def main():
    global SCRATCH
    keep = "--keep" in sys.argv
    stamp = time.strftime("%Y%m%dT%H%M%S", time.gmtime()) + f"-{os.getpid()}"
    SCRATCH = os.path.join(os.environ.get("TEMP") or os.environ.get("TMP") or tempfile.gettempdir(),
                           "opencode", "ag0-py-selftest", stamp)
    os.makedirs(SCRATCH, exist_ok=True)
    print(f"AG0 python selftest  scratch={SCRATCH}")
    print(f"python: {sys.version.split()[0]}  platform: {sys.platform}  server: {SERVER}")

    main_checks_ws = os.path.join(SCRATCH, "ws-main")
    os.makedirs(main_checks_ws, exist_ok=True)
    srv = Server("main", main_checks_ws)
    print(f"server up: {srv.origin} (ephemeral)")
    try:
        for name, fn in make_defense_checks(srv) + make_transfer_checks(srv) + make_save_checks(srv):
            check(name, fn)
    finally:
        rc = srv.graceful_stop()
        stdout_rest = srv.p.stdout.read() if srv.stdout_extra is None else srv.stdout_extra
        def a6_a7():
            log = srv.stderr_text()
            ok = rc == 0 and b"\n" not in stdout_rest and "shutdown complete" in log and "[ag0-python]" in log
            return ok, f"graceful exit rc={rc}; stdout lines total=1 ({len(stdout_rest)} extra bytes); stderr has traffic+shutdown logs"
        check("A6/A7 clean shutdown: exit 0, exactly one stdout line, logs on stderr", a6_a7)
        leftovers = [n for n in os.listdir(main_checks_ws) if n.startswith(".ag0-tmp-")]
        check("A7b workspace hygiene after shutdown: only state + saved files, no temps",
              lambda: (not leftovers and STATE_NAME in os.listdir(main_checks_ws),
                       f"temps={leftovers or 'none'}; entries={ws_listing(main_checks_ws)}"))

    for name, fn in make_lifecycle_checks():
        check(name, fn)
    for name, fn in make_static_checks(None):
        check(name, fn)
    for name, fn in make_persistence_checks():
        check(name, fn)
    for name, fn in make_hardening_checks():
        check(name, fn)

    counts = {}
    for _, status, _ in RESULTS:
        counts[status] = counts.get(status, 0) + 1
    print("\n== summary ==")
    print("scratch: " + SCRATCH)
    print("counts: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())))
    fails = [n for n, st, _ in RESULTS if st == "FAIL"]
    if fails:
        print("FAILURES:")
        for f in fails:
            print("  - " + f)
    if not keep:
        try:
            shutil.rmtree(SCRATCH, ignore_errors=False)
        except OSError as exc:
            print(f"(scratch kept: cleanup failed: {exc})")
    else:
        print("(--keep: scratch retained)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
