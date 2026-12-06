#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AG0 disposable prototype - Python loopback service (mode "python").

Implements the fixed shared interface in ``../contract.md``. Standard
library only; CPython 3.14. Launch (fixed CLI):

    python prototypes/ag0/python/server.py --workspace <existing-scratch-dir> --peer-origin <loopback-url>

Behavior required by the contract:
- Binds IPv4 ``127.0.0.1`` on an ephemeral port and, after listening,
  prints exactly one readiness line ``{"origin":"http://127.0.0.1:<port>"}``
  to stdout.  Traffic logs go to stderr only.
- Serves ``shell/index.html`` and ``shell/app.js`` at ``/`` and ``/app.js``
  from the neighboring ``prototypes/ag0/shell/`` directory (owned by another
  worker; missing files answer ``404 {"error":"not-found"}``).
- ``GET /config.json`` returns ``{"version":1,"mode":"python","peerOrigin":...,
  "sessionToken":...}``.
- Host must be the exact ``127.0.0.1:<port>`` loopback value; a mismatched
  ``Origin`` is rejected and POST requires the shell origin exactly; API
  requests require the per-run ``X-AG0-Session`` token.  No CORS headers are
  ever emitted on API routes.
- POST/GET version-1 operations: ``/api/v1/transfer``, ``/api/v1/document``,
  ``/api/v1/save``, ``/api/v1/file`` plus runner-only faults ``defer``,
  ``drop-ack`` (transfer) and ``fail-save`` (save).  Any other method is
  still routed through the full Host/Origin/session guard (never the
  framework's 501 short-circuit): authenticated requests on known
  operations get ``405``, unauthenticated ones get ``401``, and unknown
  paths get ``404``.  Saved bytes are validated as UTF-8 before any
  replacement (like the transfer payload), so a refused save can not alter
  existing workspace data.
- Only the CLI-selected scratch root is writable.  File names are safe
  single components matching ``^ag0-[A-Za-z0-9_-]+\\.(txt|md)$`` (same rule
  as the Node service; no dots in the stem, no ``..``, no separators).
  ``transferId`` follows ``[A-Za-z0-9_-]{1,64}`` and rejects the reserved
  ids ``__proto__``, ``constructor`` and ``prototype`` on POST and GET,
  like the Node service.  No component of the root path may be a
  symlink/junction/reparse point (start-up and re-checked per API request
  and per state/save write/read); link targets are rejected; the hidden
  state file is reserved for the service and verified to be an ordinary
  file before use.  JSON bodies are bounded to 128 KiB and the serialized
  transfer journal to 8 MiB (``507 storage-limit`` keeps the previous
  state intact; restart reads with the same bound).  A rejected request's
  unread body is discarded within a strict byte/time budget before the
  error response is written and the socket is closed with an explicit
  ``Connection: close`` header, so a clean 413/415/4xx is delivered
  instead of a reset (Windows resets a close that still has queued receive
  data).  Replacements are atomic (temp file + ``os.replace`` + fsync) so
  a failed save preserves original bytes and a restart cannot expose
  partial state.
- Shutdown: Ctrl+C (SIGINT/KeyboardInterrupt), SIGTERM (POSIX) / SIGBREAK
  (Windows CTRL_BREAK_EVENT), or stdin EOF when the launcher sets
  ``AG0_EXIT_ON_STDIN_CLOSE=1``.  The stdin monitor calls
  ``server.shutdown()`` from its own thread, never from the serve_forever
  thread.
- Scope US-001/US-004/US-005/US-008 comparison service.  There is no worker
  execution endpoint; document bytes are only stored and served as literal
  data.

Test-only hooks (not part of the shared CLI, never change auth or write
scope): ``AG0_SHELL_DIR`` overrides the shell directory;
``AG0_EXIT_ON_STDIN_CLOSE=1`` enables the stdin EOF shutdown monitor.
"""

import argparse
import base64
import binascii
import json
import os
import re
import secrets
import signal
import stat
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

MODE = "python"
PROTOCOL_VERSION_LABEL = "AG0-Python/1"

# Hidden names reserved for the service inside the workspace root.
STATE_NAME = ".ag0-transfers.json"
TMP_PREFIX = ".ag0-tmp-"

MAX_BODY = 128 * 1024  # 128 KiB contract bound for JSON bodies

# Bounded discard of a rejected request's unread body (correction F1/F2):
# never chase more than DRAIN_LIMIT bytes, one read for more than
# DRAIN_READ_TIMEOUT seconds, or the whole drain for DRAIN_TOTAL_TIMEOUT.
DRAIN_LIMIT = 2 * MAX_BODY
DRAIN_READ_TIMEOUT = 1.5
DRAIN_TOTAL_TIMEOUT = 5.0

# Transfer ids the contract reserves (correction F3; the Node service
# refuses the same set on POST /api/v1/transfer and GET /api/v1/document).
RESERVED_IDS = frozenset(("__proto__", "constructor", "prototype"))

# Contract v2 (auditor corrections): serialized transfer journal limit,
# enforced before every replacement and read with the same bound on restart.
JOURNAL_LIMIT = 8 * 1024 * 1024
JS_MAX_REVISION = 9007199254740991  # 2**53 - 1

# Workspace write probe uses an exclusive random name (never the fixed
# legacy ".ag0-write-probe", which clobbered pre-existing files).
PROBE_PREFIX = ".ag0-probe-"

ID_RE = re.compile(r"\A[A-Za-z0-9_-]{1,64}\Z")
NAME_RE = re.compile(r"\Aag0-[A-Za-z0-9_-]+\.(?:txt|md)\Z")
FORMAT_RE = re.compile(r"\A[A-Za-z0-9._-]{1,32}\Z")
LINE_ENDINGS = ("lf", "crlf", "none")

DOC_KEYS = ("id", "revision", "format", "encoding", "lineEndings", "dirty", "bytesBase64")
TRANSFER_KEYS = ("version", "transferId", "document", "fault")
SAVE_KEYS = ("version", "name", "bytesBase64", "fault")
TRANSFER_FAULTS = ("defer", "drop-ack")
SAVE_FAULTS = ("fail-save",)

ERROR_LABELS = {
    400: "bad-request",
    401: "unauthorized",
    403: "forbidden",
    404: "not-found",
    405: "method-not-allowed",
    409: "conflict",
    413: "too-large",
    414: "uri-too-long",
    415: "unsupported-media-type",
    500: "internal",
    501: "not-implemented",
    503: "save-failed",
    505: "http-version-not-supported",
    507: "storage-limit",
}

SHELL_CONTENT_TYPES = {
    "index.html": ("text/html", "utf-8"),
    "app.js": ("text/javascript", "utf-8"),
}


class StartupError(Exception):
    """Fatal start-up condition; message goes to stderr, exit code 2."""


class RequestError(Exception):
    """Deterministic API error: HTTP status plus contract error code."""

    def __init__(self, status, error, detail=None):
        super().__init__(f"{status} {error}")
        self.status = status
        self.error = error
        self.detail = detail

    def body(self):
        obj = {"error": self.error}
        if self.detail and self.status == 400:
            obj["detail"] = self.detail
        return obj


def json_bytes(obj):
    return json.dumps(obj, ensure_ascii=True, separators=(",", ":")).encode("utf-8")


def is_link_or_reparse(path):
    """True if ``path`` itself is a symlink, Windows junction, or reparse point."""
    try:
        st = os.lstat(path)
    except OSError:
        return False
    if stat.S_ISLNK(st.st_mode):
        return True
    if hasattr(os.path, "isjunction") and os.path.isjunction(path):
        return True
    attrs = getattr(st, "st_file_attributes", 0)
    return bool(attrs & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400))


def path_component_chain(path):
    """Cumulative absolute prefixes of ``path``, outermost first.

    The drive/root boundary itself is excluded (it cannot be a link)."""
    chain = []
    cur = os.path.normpath(path)
    while True:
        parent, name = os.path.split(cur)
        if name in ("", "\\", "/"):
            break
        chain.append(cur)
        if parent == cur:
            break
        cur = parent
    chain.reverse()
    return chain


def first_link_component(path):
    """First component of ``path`` that is a link/junction/reparse point, else None."""
    for component in path_component_chain(path):
        if is_link_or_reparse(component):
            return component
    return None


def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_document_strict(doc):
    """Return the dict when it matches the contract document shape, else raise."""
    if not isinstance(doc, dict) or set(doc) != set(DOC_KEYS):
        raise RequestError(400, "bad-request", "document-keys")
    if not isinstance(doc["id"], str) or not ID_RE.match(doc["id"]):
        raise RequestError(400, "bad-request", "document-id")
    if not is_int(doc["revision"]) or not (1 <= doc["revision"] <= JS_MAX_REVISION):
        raise RequestError(400, "bad-request", "document-revision")
    if not isinstance(doc["format"], str) or not FORMAT_RE.match(doc["format"]):
        raise RequestError(400, "bad-request", "document-format")
    if doc["encoding"] != "utf-8":
        raise RequestError(400, "bad-request", "document-encoding")
    if doc["lineEndings"] not in LINE_ENDINGS:
        raise RequestError(400, "bad-request", "document-line-endings")
    if not isinstance(doc["dirty"], bool):
        raise RequestError(400, "bad-request", "document-dirty")
    raw = decode_b64(doc.get("bytesBase64"))
    try:
        raw.decode("utf-8")
    except UnicodeDecodeError:
        raise RequestError(400, "bad-request", "document-utf8") from None
    return doc


def decode_b64(value):
    if not isinstance(value, str) or len(value) > MAX_BODY:
        raise RequestError(400, "bad-request", "bytes-base64")
    try:
        return base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise RequestError(400, "bad-request", "bytes-base64") from None


def validate_name(name):
    """Single-component ``^ag0-[A-Za-z0-9_-]+\\.(txt|md)$`` name (correction
    F4: same charset as the Node service; no dots in the stem, no ``..``)."""
    if not isinstance(name, str):
        raise RequestError(400, "bad-request", "name")
    if (".." in name) or ("/" in name) or ("\\" in name) or ("\x00" in name):
        raise RequestError(400, "bad-request", "name")
    if name != os.path.basename(name):
        raise RequestError(400, "bad-request", "name")
    if not NAME_RE.match(name):
        raise RequestError(400, "bad-request", "name")
    return name


class TransferStore:
    """Persistent transfer records + workspace file operations (one lock)."""

    def __init__(self, root):
        self.lock = threading.RLock()
        self.root = root
        self.state_path = os.path.join(root, STATE_NAME)
        self.root_real = os.path.normcase(os.path.realpath(root))
        self.transfers = {}  # transferId -> {"status": "pending"|"committed", "document": dict}
        self.load_initial()

    # -- state file -------------------------------------------------------

    def check_state_file_ordinary(self):
        if os.path.lexists(self.state_path):
            if is_link_or_reparse(self.state_path):
                raise StartupError(f"state path is a link/reparse point: {self.state_path}")
            try:
                st = os.stat(self.state_path)
            except OSError:
                raise StartupError(f"cannot stat state file: {self.state_path}") from None
            if not stat.S_ISREG(st.st_mode):
                raise StartupError(f"state file is not an ordinary file: {self.state_path}")

    def load_initial(self):
        if not os.path.lexists(self.state_path):
            return
        self.check_state_file_ordinary()
        try:
            with open(self.state_path, "rb") as fh:
                raw = fh.read(JOURNAL_LIMIT + 1)
        except OSError:
            raise StartupError(f"cannot read state file: {self.state_path}") from None
        # Consistent read bound (auditor correction): a journal larger than
        # the contract limit is refused, never truncated-and-parsed.
        if len(raw) > JOURNAL_LIMIT:
            raise StartupError(f"state file exceeds the {JOURNAL_LIMIT}-byte journal limit: {self.state_path}")
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise StartupError(f"corrupt state file: {self.state_path}") from None
        if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("transfers"), dict):
            raise StartupError(f"corrupt state file: {self.state_path}")
        for tid, entry in data["transfers"].items():
            if not isinstance(tid, str) or not ID_RE.match(tid):
                raise StartupError(f"corrupt state file entry: {tid!r}")
            if not isinstance(entry, dict) or entry.get("status") not in ("pending", "committed") \
                    or not isinstance(entry.get("document"), dict):
                raise StartupError(f"corrupt state file entry: {tid!r}")
            try:
                validate_document_strict(entry["document"])
            except RequestError:
                raise StartupError(f"corrupt state file entry: {tid!r}") from None
            self.transfers[tid] = {"status": entry["status"], "document": entry["document"]}

    def persist_candidate_locked(self, tid, entry):
        """Replace the journal with ``tid`` set to ``entry`` (caller holds the lock).

        Contract v2: the serialized journal is limited to ``JOURNAL_LIMIT``;
        the size check runs before the replacement, and neither the file nor
        the in-memory map changes when the next record would exceed it
        (``507 storage-limit`` keeps the previous state intact)."""
        candidate = dict(self.transfers)
        candidate[tid] = entry
        payload = json_bytes({"version": 1, "transfers": candidate})
        if len(payload) > JOURNAL_LIMIT:
            raise RequestError(507, "storage-limit")
        self._atomic_replace(self.state_path, payload, reserved=True)
        self.transfers[tid] = entry

    # -- shared primitives -------------------------------------------------

    def revalidate_root(self):
        """Re-check the approved root at use time (auditor correction).

        No component of the root path may be a symlink/junction/reparse
        point, and the resolved identity must still equal what startup
        approved.  Limits (disclosed): a local user who can rename/create
        entries inside the approved tree can still race between a check and
        the subsequent syscall (TOCTOU); stdlib open() has no
        handle-relative/O_NOFOLLOW mode on Windows.  These checks make an
        accidental or single-step link swap fail closed, not an actively
        racing local attacker fail safe."""
        if not os.path.isdir(self.root):
            raise RequestError(500, "internal", "workspace-missing")
        offender = first_link_component(self.root)
        if offender is not None:
            raise RequestError(403, "forbidden", "root-component-reparse")
        current = os.path.normcase(os.path.realpath(self.root))
        if current != self.root_real:
            raise RequestError(403, "forbidden", "root-moved")

    def target_path(self, name):
        validate_name(name)
        self.revalidate_root()
        target = os.path.join(self.root, name)
        if os.path.lexists(target):
            if is_link_or_reparse(target):
                raise RequestError(403, "forbidden", "link-target")
            st = os.stat(target)
            if not stat.S_ISREG(st.st_mode):
                raise RequestError(403, "forbidden", "not-ordinary-file")
        if not os.path.isdir(self.root):
            raise RequestError(500, "internal", "workspace-missing")
        if os.name == "nt":
            probe = os.path.join(self.root_real, name.lower())
        else:
            probe = os.path.normpath(os.path.join(self.root_real, name))
        if not (len(probe) == len(self.root_real) + 1 + len(name)
                and probe.startswith(self.root_real + os.sep)):
            raise RequestError(403, "forbidden", "outside-root")
        return target

    def _atomic_replace(self, target, payload, reserved=False):
        """temp file -> fsync -> os.replace; leaves the original intact on failure."""
        if reserved:
            self.check_state_file_ordinary()
        directory = os.path.dirname(target)
        fd, tmp = tempfile.mkstemp(prefix=TMP_PREFIX, dir=directory)
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(payload)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, target)
            tmp = None
        finally:
            if tmp is not None:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
        if os.name != "nt":
            try:
                dfd = os.open(directory, os.O_RDONLY)
                try:
                    os.fsync(dfd)
                finally:
                    os.close(dfd)
            except OSError:
                pass

    # -- operations --------------------------------------------------------

    def save_file(self, name, data):
        target = self.target_path(name)
        with self.lock:
            self._atomic_replace(target, data)
        return target

    def read_file(self, name):
        target = self.target_path(name)
        if not os.path.lexists(target):
            raise RequestError(404, "not-found")
        with self.lock:
            with open(target, "rb") as fh:
                return fh.read()


def committed_record(tid, doc):
    return {"version": 1, "status": "committed", "transferId": tid, "document": doc}


def pending_record(tid):
    return {"version": 1, "status": "pending", "transferId": tid}


class Ag0HTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, app):
        self.app = app
        super().__init__(("127.0.0.1", 0), app.handler_class)
        self.port = self.server_address[1]
        self.origin = f"http://127.0.0.1:{self.port}"
        self.expected_host = f"127.0.0.1:{self.port}"


class Ag0Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = PROTOCOL_VERSION_LABEL
    sys_version = ""
    timeout = 30

    # -- plumbing ----------------------------------------------------------

    @property
    def app(self):
        return self.server.app

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[{server_version_log()}] {fmt % args}\n")
        sys.stderr.flush()

    def log_event(self, message):
        sys.stderr.write(f"[{server_version_log()}] {message}\n")
        sys.stderr.flush()

    def _send(self, status, payload, content_type, extra=None, head_only=False):
        """Send a complete response with exact Content-Length (HTTP/1.1 safe).

        Whenever the connection is marked for closing (error responses,
        framework failures, explicit client ``close``), announce it with a
        ``Connection: close`` header so well-behaved keep-alive clients do
        not reuse a socket that is about to go away (correction F2).
        """
        headers = dict(extra or {})
        if self.close_connection:
            headers.setdefault("Connection", "close")
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            for key, value in headers.items():
                self.send_header(key, value)
            self.end_headers()
            if not head_only:
                self.wfile.write(payload)
            self.wfile.flush()
        except OSError:
            self.close_connection = True

    def _send_json(self, status, obj, head_only=False):
        payload = json_bytes(obj)
        self._send(status, payload, "application/json; charset=utf-8", head_only=head_only)

    def _send_bytes(self, status, payload, content_type, head_only=False):
        self._send(status, payload, content_type, head_only=head_only)

    def _drop_connection(self, why):
        """Close without any response (lost acknowledgment simulation)."""
        self.close_connection = True
        self.log_event(f"{self.command} {self.path} -> (connection dropped: {why})")

    def _drain_request_body(self):
        """Discard an unread request body before closing (corrections F1/F-C).

        Bounded three ways: at most ``DRAIN_LIMIT`` bytes are ever chased
        (an unknown or hostile declared length is capped, never followed
        off-list), one read waits at most ``DRAIN_READ_TIMEOUT`` seconds,
        and the whole drain is bounded by ``DRAIN_TOTAL_TIMEOUT``.  A slow,
        stalled, or oversized sender therefore still ends in a close after
        the budget instead of pinning a worker thread.  It only runs when
        the connection is already marked for closing; exact declared
        lengths are framing-safe to discard for any method, while the blind
        discard for broken framing stays POST-only.
        """
        command = getattr(self, "command", None)
        if command is None or not getattr(self, "close_connection", False):
            return
        if getattr(self, "_body_unknown", False):
            if command != "POST":
                return
            remaining = DRAIN_LIMIT          # framing broken: bounded blind discard
        else:
            remaining = min(getattr(self, "_body_remaining", 0), DRAIN_LIMIT)
        if remaining <= 0:
            return
        sock = self.connection
        try:
            previous = sock.gettimeout()
        except OSError:
            return
        deadline = time.monotonic() + DRAIN_TOTAL_TIMEOUT
        try:
            while remaining > 0:
                budget = deadline - time.monotonic()
                if budget <= 0:
                    return
                try:
                    sock.settimeout(min(DRAIN_READ_TIMEOUT, budget))
                    chunk = self.rfile.read1(min(remaining, 65536))
                except OSError:
                    return
                if not chunk:
                    return  # peer stopped sending early
                remaining -= len(chunk)
                if not getattr(self, "_body_unknown", False):
                    self._body_remaining = max(0, self._body_remaining - len(chunk))
        finally:
            try:
                sock.settimeout(previous)
            except OSError:
                pass

    def send_error(self, code, message=None, explain=None):
        """All framework-level failures answer with contract-shaped JSON."""
        try:
            error = ERROR_LABELS.get(code, "internal")
            self._send_json(code, {"error": error}, head_only=self.command == "HEAD")
        except Exception:
            self.close_connection = True

    # -- request entry points ----------------------------------------------

    def do_GET(self):
        self.dispatch("GET")

    def do_HEAD(self):
        self.dispatch("HEAD")

    def do_POST(self):
        self.dispatch("POST")

    def __getattr__(self, name):
        """Route EVERY HTTP method through the guarded dispatch pipeline.

        ``BaseHTTPRequestHandler`` answers an unsupported verb (PUT, DELETE,
        OPTIONS, ...) with a bare ``501 not-implemented`` before the service
        sees the request, which skips the Host/Origin/session guards and is
        not in the contract table (correction F-C).  The framework looks the
        handler up as ``getattr(self, "do_" + command)``; falling back here
        keeps the known verbs above intact and sends everything else into
        ``dispatch``, where a known operation answers ``405`` only after the
        session guard (``401``) has passed and unknown paths answer ``404``.
        """
        if name.startswith("do_"):
            command = name[3:] or None
            return lambda: self.dispatch(command)
        raise AttributeError(name)

    def dispatch(self, method):
        # Per-request body bookkeeping for the bounded reject-drain below.
        # The handler instance is reused across keep-alive requests, so the
        # state must be reset here, at the top of every request.
        self._body_remaining = 0
        self._body_unknown = False
        if method != "POST":
            # Unsupported verbs (correction F-C) may still carry a declared
            # body; track it here so a closing error response can discard it
            # with the same byte/time bound as POST (framing-safe: exact
            # declared lengths only, no blind discard outside POST).
            raw_len = self.headers.get("Content-Length") if self.headers is not None else None
            if raw_len is not None:
                try:
                    declared = int(raw_len)
                except ValueError:
                    self._body_remaining = 0
                else:
                    self._body_remaining = declared if declared >= 0 else 0
        try:
            parts = urlsplit(self.path)
            path = parts.path
            query = parse_qs(parts.query, keep_blank_values=True)
        except ValueError:
            self.close_connection = True
            self._drain_request_body()
            self._send_json(400, {"error": "bad-request", "detail": "invalid-url"})
            return
        try:
            self.authorize(method, path)
            body = self.read_json_body(method, path)
            if path.startswith("/api/"):
                # Revalidate the approved root before every API operation
                # (auditor correction), after the body is consumed so the
                # framing stays intact on the keep-alive path.
                self.app.store.revalidate_root()
            status, obj = self.route(method, path, query, body)
            if status is None:  # drop-ack or served static already handled
                return
            if self._body_remaining > 0 or self._body_unknown:
                # Answer completed while the request body is still unread
                # (typical for unsupported verbs, correction F-C): staying
                # keep-alive would make the leftovers parse as the next
                # request, so close explicitly after a bounded discard.
                self.close_connection = True
                self._drain_request_body()
            self._send_json(status, obj, head_only=(method == "HEAD"))
        except RequestError as exc:
            if exc.status in (400, 401, 403, 405, 413, 415) or self._body_remaining > 0:
                # A keep-alive continuation is only safe when the request
                # body was fully consumed; otherwise announce the close.
                self.close_connection = True
            # A closing response must not race unread receive data: on
            # Windows the stack resets the connection when close() runs
            # with queued data, swallowing the error response (correction
            # F1).  Discard the rejected body within a strict byte/time
            # budget first, then answer with the explicit close header.
            self._drain_request_body()
            self._send_json(exc.status, exc.body())
        except StartupError as exc:
            # Service-reserved state path was tampered with while running.
            self.close_connection = True
            self._drain_request_body()
            self.log_event(f"{method} {path} -> 500 (state reserved: {exc})")
            try:
                self._send_json(500, {"error": "internal", "detail": "state-unavailable"})
            except OSError:
                pass
        except BrokenPipeError:
            self.close_connection = True
        except OSError as exc:
            self.close_connection = True
            self._drain_request_body()
            self.log_event(f"{method} {path} -> 500 (operating-system error: {exc.strerror or exc})")
            try:
                self._send_json(500, {"error": "internal", "detail": "operating-system-error"})
            except OSError:
                pass

    # -- defenses ----------------------------------------------------------

    def authorize(self, method, path):
        host = self.headers.get("Host")
        if host is None or host != self.server.expected_host:
            raise RequestError(403, "forbidden")
        origin = self.headers.get("Origin")
        if origin is not None and origin != self.server.origin:
            raise RequestError(403, "forbidden")
        if method == "POST" and origin is None:
            raise RequestError(403, "forbidden")
        if path.startswith("/api/"):
            token = self.headers.get("X-AG0-Session")
            try:
                token_ok = (isinstance(token, str)
                            and secrets.compare_digest(token, self.app.session_token))
            except TypeError:
                token_ok = False
            if not token_ok:
                raise RequestError(401, "unauthorized")

    def read_json_body(self, method, path):
        if method != "POST":
            return b""
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            self._body_unknown = True
            raise RequestError(400, "bad-request", "missing-content-length")
        try:
            length = int(raw_len)
        except ValueError:
            self._body_unknown = True
            raise RequestError(400, "bad-request", "invalid-content-length") from None
        if length < 0:
            self._body_unknown = True
            raise RequestError(400, "bad-request", "invalid-content-length")
        self._body_remaining = length
        if length > MAX_BODY:
            raise RequestError(413, "too-large")
        ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
        if ctype != "application/json":
            raise RequestError(415, "unsupported-media-type")
        body = self.rfile.read(length)
        self._body_remaining = max(0, length - len(body))
        if len(body) != length:
            raise RequestError(400, "bad-request", "truncated-body")
        return body

    def parse_json(self, body, allowed_keys):
        try:
            obj = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise RequestError(400, "bad-request", "invalid-json") from None
        if not isinstance(obj, dict):
            raise RequestError(400, "bad-request", "object-required")
        if not set(obj).issubset(allowed_keys) or "version" not in obj:
            raise RequestError(400, "bad-request", "body-keys")
        if not is_int(obj["version"]) or obj["version"] != 1:
            raise RequestError(400, "bad-request", "version")
        return obj

    # -- routing -----------------------------------------------------------

    def route(self, method, path, query, body):
        if path in ("/", "/app.js", "/index.html"):
            if method not in ("GET", "HEAD"):
                raise RequestError(405, "method-not-allowed")
            return self.serve_shell(path, head_only=(method == "HEAD"))
        if path == "/favicon.ico":
            if method not in ("GET", "HEAD"):
                raise RequestError(405, "method-not-allowed")
            return 404, {"error": "not-found"}
        if path == "/config.json":
            if method != "GET":
                raise RequestError(405, "method-not-allowed")
            return 200, self.app.config_body
        if path == "/api/v1/transfer":
            if method != "POST":
                raise RequestError(405, "method-not-allowed")
            return self.handle_transfer(body)
        if path == "/api/v1/document":
            if method != "GET":
                raise RequestError(405, "method-not-allowed")
            return self.handle_document(query)
        if path == "/api/v1/save":
            if method != "POST":
                raise RequestError(405, "method-not-allowed")
            return self.handle_save(body)
        if path == "/api/v1/file":
            if method != "GET":
                raise RequestError(405, "method-not-allowed")
            return self.handle_file(query)
        if path == "/api/v1/execute":
            # US-005: the comparison contract has no execution endpoint.
            raise RequestError(404, "not-found")
        if path.startswith("/api/"):
            raise RequestError(404, "not-found")
        raise RequestError(404, "not-found")

    def serve_shell(self, path, head_only):
        name = "index.html" if path in ("/", "/index.html") else "app.js"
        shell_path = os.path.join(self.app.shell_dir, name)
        if os.path.lexists(shell_path) and not is_link_or_reparse(shell_path):
            try:
                with open(shell_path, "rb") as fh:
                    payload = fh.read()
            except OSError:
                raise RequestError(500, "internal", "shell-read-failed") from None
            content_type, encoding = SHELL_CONTENT_TYPES[name]
            # Single header path through _send so a connection already
            # marked for closing still echoes Connection: close.
            self._send_bytes(200, payload, f"{content_type}; charset={encoding}", head_only=head_only)
            return None, None
        return 404, {"error": "not-found"}

    def one_param(self, query, key):
        values = query.get(key)
        if set(query) != {key} or not isinstance(values, list) or len(values) != 1:
            raise RequestError(400, "bad-request", "query")
        return values[0]

    # -- version 1 operations ----------------------------------------------

    def handle_transfer(self, body):
        obj = self.parse_json(body, TRANSFER_KEYS)
        tid = obj.get("transferId")
        if not isinstance(tid, str) or tid in RESERVED_IDS or not ID_RE.match(tid):
            raise RequestError(400, "bad-request", "transfer-id")
        if "fault" in obj and obj["fault"] not in TRANSFER_FAULTS:
            raise RequestError(400, "bad-request", "fault")
        doc = validate_document_strict(obj.get("document"))
        fault = obj.get("fault")
        store = self.app.store
        with store.lock:
            store.revalidate_root()
            entry = store.transfers.get(tid)
            if entry is not None:
                if entry["document"] != doc:
                    raise RequestError(409, "conflict")
                if entry["status"] == "committed":
                    return 200, committed_record(tid, doc)
                if fault == "defer":
                    return 202, pending_record(tid)
                store.persist_candidate_locked(tid, {"status": "committed", "document": doc})
                if fault == "drop-ack":
                    self._drop_connection("drop-ack after commit")
                    return None, None
                return 200, committed_record(tid, doc)
            if fault == "defer":
                store.persist_candidate_locked(tid, {"status": "pending", "document": doc})
                return 202, pending_record(tid)
            store.persist_candidate_locked(tid, {"status": "committed", "document": doc})
        if fault == "drop-ack":
            self._drop_connection("drop-ack after commit")
            return None, None
        return 200, committed_record(tid, doc)

    def handle_document(self, query):
        tid = self.one_param(query, "transferId")
        if tid in RESERVED_IDS or not ID_RE.match(tid):
            raise RequestError(400, "bad-request", "transfer-id")
        store = self.app.store
        with store.lock:
            entry = store.transfers.get(tid)
            if entry is None or entry["status"] != "committed":
                raise RequestError(404, "not-found")
            return 200, committed_record(tid, entry["document"])

    def handle_save(self, body):
        obj = self.parse_json(body, SAVE_KEYS)
        name = obj.get("name")
        if "fault" in obj and obj["fault"] not in SAVE_FAULTS:
            raise RequestError(400, "bad-request", "fault")
        data = decode_b64(obj.get("bytesBase64"))
        # Correction F-D: the contract payload carries UTF-8 bytes, and the
        # transfer path already enforces that; validate the decoded save
        # bytes the same way BEFORE any replacement so a refused write can
        # not touch existing workspace data (matches the Node service).
        try:
            data.decode("utf-8")
        except UnicodeDecodeError:
            raise RequestError(400, "bad-request", "save-utf8") from None
        validate_name(name)
        if obj.get("fault") == "fail-save":
            # Deterministic interruption point: report failure before any
            # replacement; the original bytes (if any) stay intact.
            raise RequestError(503, "save-failed")
        store = self.app.store
        try:
            store.save_file(name, data)
        except OSError as exc:
            self.log_event(f"save {name!r} failed: {exc.strerror or exc}")
            raise RequestError(500, "internal", "save-write-failed") from None
        return 200, {"version": 1, "status": "saved", "name": name}

    def handle_file(self, query):
        name = self.one_param(query, "name")
        validate_name(name)
        store = self.app.store
        try:
            data = store.read_file(name)
        except FileNotFoundError:
            raise RequestError(404, "not-found") from None
        except OSError as exc:
            self.log_event(f"read {name!r} failed: {exc.strerror or exc}")
            raise RequestError(500, "internal", "file-read-failed") from None
        return 200, {"version": 1, "name": name, "bytesBase64": base64.b64encode(data).decode("ascii")}


def server_version_log():
    return "ag0-python"


class Application:
    def __init__(self, workspace, peer_origin, shell_dir):
        self.root = workspace
        self.peer_origin = peer_origin
        self.shell_dir = shell_dir
        self.session_token = secrets.token_urlsafe(32)
        self.store = TransferStore(workspace)
        self.handler_class = Ag0Handler
        self.config_body = {
            "version": 1,
            "mode": MODE,
            "peerOrigin": peer_origin,
            "sessionToken": self.session_token,
        }


# -- start-up validation ------------------------------------------------------

def default_shell_dir():
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.normpath(os.path.join(here, "..", "shell"))


def validate_workspace(value):
    path = os.path.abspath(value)
    if not os.path.isdir(path):
        raise StartupError("--workspace must be an existing directory")
    offender = first_link_component(path)
    if offender is not None:
        raise StartupError("--workspace must not be or pass through a symlink, junction, "
                           f"or reparse point: {offender}")
    # Writability probe (auditor correction): exclusive random name via
    # mkstemp; the legacy fixed ".ag0-write-probe" clobbered a pre-existing
    # file of that name.  Anything already in the directory is left intact.
    probe_fd = None
    probe_path = None
    try:
        probe_fd, probe_path = tempfile.mkstemp(prefix=PROBE_PREFIX, dir=path)
        os.close(probe_fd)
        probe_fd = None
    except OSError:
        raise StartupError("--workspace is not writable") from None
    finally:
        if probe_fd is not None:
            try:
                os.close(probe_fd)
            except OSError:
                pass
        if probe_path is not None:
            try:
                os.unlink(probe_path)
            except OSError:
                pass
    return path


def normalize_peer_origin(value):
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError:
        raise StartupError("--peer-origin must be a loopback URL") from None
    if (parsed.scheme != "http" or parsed.hostname != "127.0.0.1"
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment
            or parsed.username or parsed.password):
        raise StartupError("--peer-origin must be an http://127.0.0.1[:port] URL")
    return f"http://127.0.0.1:{port}" if port else "http://127.0.0.1"


# -- shutdown plumbing --------------------------------------------------------

def shutdown_from_other_thread(server, reason):
    """server.shutdown() blocks for serve_forever, so never call it there."""
    def _run():
        try:
            server.shutdown()
        except Exception:
            pass
    sys.stderr.write(f"[ag0-python] stopping ({reason})\n")
    sys.stderr.flush()
    threading.Thread(target=_run, name="ag0-shutdown", daemon=True).start()


def stdin_monitor(server):
    """Watch stdin EOF in its own thread and trigger shutdown from there."""
    stream = getattr(sys, "stdin", None)
    if stream is None:
        return
    binary = getattr(stream, "buffer", stream)
    try:
        while binary.read(65536):
            pass
    except (OSError, ValueError):
        pass  # closed/invalid handle counts as gone
    shutdown_from_other_thread(server, "stdin closed")


def run(argv):
    parser = argparse.ArgumentParser(
        prog="ag0-python-server",
        description="AG0 disposable prototype Python loopback service (prototypes/ag0/contract.md).",
    )
    parser.add_argument("--workspace", required=True, metavar="<existing-scratch-dir>",
                        help="approved scratch root; the only writable location")
    parser.add_argument("--peer-origin", required=True, metavar="<loopback-url>",
                        help="launcher peer origin, reported in /config.json")
    args = parser.parse_args(argv)

    workspace = validate_workspace(args.workspace)
    peer_origin = normalize_peer_origin(args.peer_origin)
    shell_dir = os.path.abspath(os.environ.get("AG0_SHELL_DIR") or default_shell_dir())

    app = Application(workspace, peer_origin, shell_dir)
    server = Ag0HTTPServer(app)

    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, lambda *_: shutdown_from_other_thread(server, "SIGTERM"))
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, lambda *_: shutdown_from_other_thread(server, "SIGBREAK"))
    if os.environ.get("AG0_EXIT_ON_STDIN_CLOSE") == "1":
        threading.Thread(target=stdin_monitor, args=(server,), name="ag0-stdin", daemon=True).start()

    sys.stdout.write(json_bytes({"origin": server.origin}).decode("ascii") + "\n")
    sys.stdout.flush()
    app.server = server
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        sys.stderr.write("[ag0-python] stopping (KeyboardInterrupt)\n")
        sys.stderr.flush()
    finally:
        server.server_close()
        sys.stderr.write("[ag0-python] shutdown complete\n")
        sys.stderr.flush()
    return 0


def main(argv=None):
    try:
        return run(sys.argv[1:] if argv is None else argv)
    except StartupError as exc:
        sys.stderr.write(f"[ag0-python] fatal: {exc}\n")
        sys.stderr.flush()
        return 2


if __name__ == "__main__":
    sys.exit(main())
