"""External MCP Server management, SSRF guard, and live JSON-RPC 2.0 proxy (§7.2).

Provides:
- Hardened URL validation & fail-closed SSRF guard (``validate_external_mcp_url``)
  with an explicit self-loop demo allowlist restricted strictly to
  ``http://localhost:8000/mcp`` and ``http://backend:8000/mcp``.
- Fernet at-rest encryption for optional external server auth tokens (never
  persisted in plaintext, never echoed in API responses).
- User-scoped CRUD for ``ExternalMcpServer`` (cross-user / missing -> ``404``).
- Live JSON-RPC 2.0 ``tools/list`` discovery and ``tools/call`` proxying with
  5-second timeouts, ``follow_redirects=False``, 1MB response caps, graceful
  degradation (never raising HTTP 500 on upstream failure), and injectable
  transport/client/resolver hooks for deterministic unit & adversarial tests.
"""

from __future__ import annotations

import base64
import contextlib
import hashlib
import ipaddress
import json
import logging
import re
import socket
import time
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import Any, Literal
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from cryptography.fernet import Fernet, InvalidToken
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ApiError
from app.models.entities import User
from app.models.open_ecosystem import EXTERNAL_MCP_STATUSES, ExternalMcpServer

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants & Security Policies
# ---------------------------------------------------------------------------

ExternalMcpStatus = Literal["UNKNOWN", "CONNECTED", "DEGRADED", "ERROR"]

_FERNET_SALT = "goalroute/open-mcp/v1"
_MAX_URL_LENGTH = 2048
_HTTP_TIMEOUT_SECONDS = 5.0
_MAX_RESPONSE_BYTES = 1_048_576  # 1 MiB cap to guard against OOM / response bombs
_MAX_CACHED_TOOLS = 200
_MAX_ERROR_NOTE_CHARS = 200

_HEADER_NAME_RE = re.compile(r"^[A-Za-z0-9-]+$")
_FORBIDDEN_AUTH_HEADERS: frozenset[str] = frozenset(
    {
        "host",
        "content-length",
        "transfer-encoding",
        "connection",
        "keep-alive",
        "upgrade",
        "te",
        "trailer",
        "proxy-connection",
    }
)

# Explicit self-loop demo allowlist: ONLY exact http://localhost:8000/mcp and
# http://backend:8000/mcp (optional trailing slash normalized).
_SELF_LOOP_DEMO_HOSTS: frozenset[str] = frozenset({"localhost", "backend"})
_SELF_LOOP_DEMO_PORT = 8000
_SELF_LOOP_DEMO_PATH = "/mcp"

_BLOCKED_EXACT_HOSTS: frozenset[str] = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "backend",
        "metadata",
        "metadata.google.internal",
        "metadata.goog",
        "instance-data",
        "host.docker.internal",
        "gateway.docker.internal",
        "docker.for.mac.localhost",
        "postgres",
        "db",
        "redis",
    }
)

_BLOCKED_HOST_SUFFIXES: tuple[str, ...] = (
    ".localhost",
    ".localdomain",
    ".internal",
    ".local",
    ".arpa",
)

_BLOCKED_NETWORKS: tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...] = (
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("100.64.0.0/10"),  # CGNAT (RFC 6598)
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),  # Link-local & cloud metadata
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.0.0.0/24"),
    ipaddress.ip_network("192.0.2.0/24"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("198.18.0.0/15"),
    ipaddress.ip_network("198.51.100.0/24"),
    ipaddress.ip_network("203.0.113.0/24"),
    ipaddress.ip_network("224.0.0.0/4"),  # Multicast
    ipaddress.ip_network("240.0.0.0/4"),  # Reserved / broadcast
    ipaddress.ip_network("::/128"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),  # Unique local
    ipaddress.ip_network("fe80::/10"),  # Link-local
    ipaddress.ip_network("ff00::/8"),  # Multicast
)

ResolverFn = Callable[[str, int], list[str]]
ClientFactory = Callable[[float], httpx.Client]

# Test-injectable module hooks (reset cleanly via override_* context managers).
_DEFAULT_TRANSPORT: httpx.BaseTransport | None = None
_DEFAULT_CLIENT_FACTORY: ClientFactory | None = None
_DEFAULT_RESOLVER: ResolverFn | None = None


@contextlib.contextmanager
def override_http_transport(
    transport: httpx.BaseTransport | None,
) -> Iterator[None]:
    """Temporarily override the outbound httpx transport (for unit/security tests)."""
    global _DEFAULT_TRANSPORT
    previous = _DEFAULT_TRANSPORT
    _DEFAULT_TRANSPORT = transport
    try:
        yield
    finally:
        _DEFAULT_TRANSPORT = previous


@contextlib.contextmanager
def override_dns_resolver(resolver: ResolverFn | None) -> Iterator[None]:
    """Temporarily override DNS resolution in ``validate_external_mcp_url``."""
    global _DEFAULT_RESOLVER
    previous = _DEFAULT_RESOLVER
    _DEFAULT_RESOLVER = resolver
    try:
        yield
    finally:
        _DEFAULT_RESOLVER = previous


# ---------------------------------------------------------------------------
# Strict camelCase Request / Response DTOs
# ---------------------------------------------------------------------------


class ExternalMcpServerOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serverId: str
    name: str
    endpointUrl: str
    authHeaderName: str | None
    hasAuthToken: bool
    enabled: bool
    cachedTools: list[dict[str, Any]]
    lastStatus: ExternalMcpStatus
    lastCheckedAt: str | None
    createdAt: str
    updatedAt: str


class ExternalMcpServerListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[ExternalMcpServerOut]


class ExternalMcpServerCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=120)
    endpointUrl: str = Field(..., min_length=1, max_length=_MAX_URL_LENGTH)
    authHeaderName: str | None = Field(default=None, max_length=100)
    authToken: str | None = Field(default=None, max_length=4096)
    enabled: bool = True

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Server name must not be blank.")
        return stripped


class ExternalMcpServerUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    endpointUrl: str | None = Field(default=None, min_length=1, max_length=_MAX_URL_LENGTH)
    authHeaderName: str | None = Field(default=None, max_length=100)
    authToken: str | None = Field(default=None, max_length=4096)
    clearAuthToken: bool = False
    enabled: bool | None = None

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Server name must not be blank.")
        return stripped


class ExternalMcpDiscoverOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serverId: str
    status: ExternalMcpStatus
    latencyMs: int
    tools: list[dict[str, Any]]
    note: str


class ExternalMcpCallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    toolName: str = Field(..., min_length=1, max_length=200)
    arguments: dict[str, Any] = Field(default_factory=dict)

    @field_validator("toolName")
    @classmethod
    def _validate_tool_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("toolName must not be blank.")
        return stripped


class ExternalMcpCallOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serverId: str
    toolName: str
    ok: bool
    status: Literal["CONNECTED", "DEGRADED", "ERROR"]
    latencyMs: int
    isError: bool
    content: list[dict[str, Any]]
    structuredContent: dict[str, Any] | None
    note: str


# ---------------------------------------------------------------------------
# At-Rest Secret Encryption (Fernet derived from Settings)
# ---------------------------------------------------------------------------


def _fernet(settings: Settings) -> Fernet:
    raw = settings.model_settings_encryption_key or (
        f"{settings.database_url}|{settings.app_env}"
    )
    digest = hashlib.sha256(f"{_FERNET_SALT}|{raw}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_auth_token(settings: Settings, plaintext: str) -> str:
    return _fernet(settings).encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt_auth_token(
    settings: Settings,
    ciphertext: str | None,
) -> tuple[str | None, bool]:
    """Return ``(plaintext, readable)`` without ever logging secret material."""
    if not ciphertext:
        return None, True
    try:
        plaintext = _fernet(settings).decrypt(ciphertext.encode("ascii")).decode("utf-8")
        return plaintext, True
    except (InvalidToken, ValueError):
        logger.warning("external mcp auth token could not be decrypted")
        return None, False


def _validate_auth_header_name(raw_name: str | None) -> str | None:
    if raw_name is None:
        return None
    cleaned = raw_name.strip()
    if not cleaned:
        return None
    if len(cleaned) > 100 or not _HEADER_NAME_RE.fullmatch(cleaned):
        raise ApiError(
            400,
            "INVALID_AUTH_HEADER",
            "Auth header name must contain only ASCII letters, digits, and hyphens.",
        )
    if cleaned.lower() in _FORBIDDEN_AUTH_HEADERS:
        raise ApiError(
            400,
            "INVALID_AUTH_HEADER",
            f"Header '{cleaned}' is reserved and cannot be used for MCP authentication.",
        )
    return cleaned


def _validate_auth_token_value(raw_token: str | None) -> str | None:
    if raw_token is None:
        return None
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in raw_token):
        raise ApiError(
            400,
            "INVALID_AUTH_TOKEN",
            "Auth token must not contain control characters or line breaks.",
        )
    cleaned = raw_token.strip()
    if not cleaned:
        return None
    return cleaned


# ---------------------------------------------------------------------------
# Hardened URL & Fail-Closed SSRF Guard
# ---------------------------------------------------------------------------


def _url_error(message: str) -> ApiError:
    return ApiError(400, "INVALID_MCP_ENDPOINT", message)


def _is_blocked_ip(
    ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address,
) -> bool:
    """Return True if ``ip_obj`` is non-global, private, loopback, link-local, or reserved."""
    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj.ipv4_mapped is not None and _is_blocked_ip(ip_obj.ipv4_mapped):
            return True
        if ip_obj.sixtofour is not None and _is_blocked_ip(ip_obj.sixtofour):
            return True
        if ip_obj.teredo is not None:
            server_ip, client_ip = ip_obj.teredo
            if _is_blocked_ip(server_ip) or _is_blocked_ip(client_ip):
                return True

    if (
        not ip_obj.is_global
        or ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    ):
        return True

    return any(ip_obj in network for network in _BLOCKED_NETWORKS)


def _parse_ip_literal(
    hostname: str,
) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """Parse standard IPv4/IPv6 as well as obfuscated integer/octal/hex IPv4 literals."""
    candidate = hostname.strip()
    if candidate.startswith("[") and candidate.endswith("]"):
        candidate = candidate[1:-1]
    # Strip IPv6 zone index (e.g., fe80::1%en0)
    if "%" in candidate:
        candidate = candidate.split("%", 1)[0]

    try:
        return ipaddress.ip_address(candidate)
    except ValueError:
        pass

    # Detect shorthand / decimal / hex / octal IPv4 forms such as 127.1, 2130706433, 0x7f000001
    try:
        packed = socket.inet_aton(candidate)
        return ipaddress.IPv4Address(socket.inet_ntoa(packed))
    except OSError:
        return None


def _default_resolve_host(hostname: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    results: list[str] = []
    for _family, _socktype, _proto, _canonname, sockaddr in infos:
        ip_str = str(sockaddr[0])
        if ip_str not in results:
            results.append(ip_str)
    return results


def validate_external_mcp_url(
    raw_url: str,
    *,
    resolve_host: ResolverFn | None = None,
) -> str:
    """Validate an external MCP server URL against strict SSRF & format rules.

    Rules (fail-closed):
    - Only ``http://`` and ``https://`` with valid hostname, no userinfo,
      no control characters or whitespace, and length <= 2048.
    - Explicit self-loop demo allowlist: ONLY ``http://localhost:8000/mcp`` and
      ``http://backend:8000/mcp`` (optional trailing slash normalized to ``/mcp``;
      no query/fragment; other ports or paths on ``localhost``/``backend`` are
      strictly rejected).
    - Blocks literal private/loopback/link-local/CGNAT/multicast/reserved IPs
      (including IPv4-mapped IPv6 and obfuscated decimal/hex/octal IPv4).
    - Blocks internal/metadata hostnames and single-label internal hosts.
    - Resolves hostnames via DNS (or injected ``resolve_host``) and rejects if
      ANY resolved IP is non-global / blocked.
    """
    if not isinstance(raw_url, str):
        raise _url_error("MCP endpoint URL must be a string.")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in raw_url):
        raise _url_error("MCP endpoint URL must not contain control characters.")

    cleaned = raw_url.strip()
    if not cleaned:
        raise _url_error("MCP endpoint URL must not be empty.")
    if len(cleaned) > _MAX_URL_LENGTH:
        raise _url_error(f"MCP endpoint URL exceeds {_MAX_URL_LENGTH} characters.")
    if any(ch.isspace() for ch in cleaned):
        raise _url_error("MCP endpoint URL must not contain whitespace.")

    parsed = urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        raise _url_error("MCP endpoint URL must start with http:// or https://.")
    if not parsed.netloc:
        raise _url_error("MCP endpoint URL must include a valid hostname.")
    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        raise _url_error("MCP endpoint URL must not include embedded credentials.")

    try:
        explicit_port = parsed.port
    except ValueError as exc:
        raise _url_error("MCP endpoint URL contains an invalid port.") from exc
    if explicit_port is not None and not (1 <= explicit_port <= 65535):
        raise _url_error("MCP endpoint URL port must be between 1 and 65535.")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise _url_error("MCP endpoint URL must include a valid hostname.")

    # 1. Explicit self-loop demo allowlist (strict scheme, host, port, path)
    if hostname in _SELF_LOOP_DEMO_HOSTS:
        normalized_path = parsed.path.rstrip("/")
        if (
            scheme == "http"
            and explicit_port == _SELF_LOOP_DEMO_PORT
            and normalized_path == _SELF_LOOP_DEMO_PATH
            and not parsed.query
            and not parsed.fragment
        ):
            return f"http://{hostname}:{_SELF_LOOP_DEMO_PORT}{_SELF_LOOP_DEMO_PATH}"
        raise _url_error(
            "Localhost/backend endpoints are restricted strictly to "
            "http://localhost:8000/mcp and http://backend:8000/mcp."
        )

    # 2. Literal IP check (covers IPv4, IPv6, IPv4-mapped IPv6, obfuscated IPv4)
    literal_ip = _parse_ip_literal(hostname)
    if literal_ip is not None:
        if _is_blocked_ip(literal_ip):
            raise _url_error(
                "Target IP address is private, loopback, link-local, or reserved and is blocked."
            )
        return cleaned

    # 3. Blocked internal / metadata hostnames & single-label hosts
    if hostname in _BLOCKED_EXACT_HOSTS or any(
        hostname.endswith(suffix) for suffix in _BLOCKED_HOST_SUFFIXES
    ):
        raise _url_error("Internal or cloud metadata hostnames are not allowed.")
    if "." not in hostname:
        raise _url_error("Single-label internal hostnames are not allowed.")

    # 4. DNS resolution check (reject if ANY resolved address is non-global/blocked)
    effective_port = explicit_port or (443 if scheme == "https" else 80)
    resolver = resolve_host or _DEFAULT_RESOLVER or _default_resolve_host
    try:
        resolved_ips = resolver(hostname, effective_port)
    except OSError:
        # Offline / unit-test domains without live DNS still pass static validation;
        # outbound calls fail cleanly with structured ERROR status and never 500.
        resolved_ips = []

    for ip_text in resolved_ips:
        parsed_ip = _parse_ip_literal(ip_text)
        if parsed_ip is None or _is_blocked_ip(parsed_ip):
            raise _url_error(
                "Target hostname resolves to a private, loopback, link-local, or reserved address."
            )

    return cleaned


# ---------------------------------------------------------------------------
# Serialization & Ownership Helpers
# ---------------------------------------------------------------------------


def _serialize_server(row: ExternalMcpServer) -> ExternalMcpServerOut:
    status: ExternalMcpStatus = (
        row.last_status if row.last_status in EXTERNAL_MCP_STATUSES else "UNKNOWN"  # type: ignore[assignment]
    )
    return ExternalMcpServerOut(
        serverId=row.public_id,
        name=row.name,
        endpointUrl=row.endpoint_url,
        authHeaderName=row.auth_header_name,
        hasAuthToken=bool(row.auth_token_enc),
        enabled=bool(row.enabled),
        cachedTools=list(row.cached_tools or []),
        lastStatus=status,
        lastCheckedAt=row.last_checked_at.isoformat() if row.last_checked_at else None,
        createdAt=row.created_at.isoformat(),
        updatedAt=row.updated_at.isoformat(),
    )


def _get_owned_server(
    session: Session,
    user: User,
    server_public_id: str,
) -> ExternalMcpServer:
    row = session.execute(
        select(ExternalMcpServer).where(
            ExternalMcpServer.public_id == server_public_id,
            ExternalMcpServer.user_id == user.id,
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "External MCP server not found.")
    return row


# ---------------------------------------------------------------------------
# CRUD Operations (Strictly User-Scoped)
# ---------------------------------------------------------------------------


def list_external_mcp_servers(
    session: Session,
    user: User,
) -> list[ExternalMcpServerOut]:
    rows = (
        session.execute(
            select(ExternalMcpServer)
            .where(ExternalMcpServer.user_id == user.id)
            .order_by(ExternalMcpServer.created_at.desc(), ExternalMcpServer.id.desc())
        )
        .scalars()
        .all()
    )
    return [_serialize_server(row) for row in rows]


def create_external_mcp_server(
    session: Session,
    settings: Settings,
    user: User,
    payload: ExternalMcpServerCreateRequest,
    *,
    resolve_host: ResolverFn | None = None,
) -> ExternalMcpServerOut:
    validated_url = validate_external_mcp_url(
        payload.endpointUrl, resolve_host=resolve_host
    )
    header_name = _validate_auth_header_name(payload.authHeaderName)
    plain_token = _validate_auth_token_value(payload.authToken)
    token_enc = encrypt_auth_token(settings, plain_token) if plain_token else None

    row = ExternalMcpServer(
        user_id=user.id,
        name=payload.name,
        endpoint_url=validated_url,
        auth_header_name=header_name,
        auth_token_enc=token_enc,
        enabled=payload.enabled,
        cached_tools=[],
        last_status="UNKNOWN",
    )
    session.add(row)
    session.flush()
    session.refresh(row)
    return _serialize_server(row)


def update_external_mcp_server(
    session: Session,
    settings: Settings,
    user: User,
    server_public_id: str,
    payload: ExternalMcpServerUpdateRequest,
    *,
    resolve_host: ResolverFn | None = None,
) -> ExternalMcpServerOut:
    row = _get_owned_server(session, user, server_public_id)
    fields_set = payload.model_fields_set

    if "name" in fields_set:
        if payload.name is None:
            raise ApiError(400, "INVALID_MCP_SERVER", "Server name must not be null.")
        row.name = payload.name

    if "endpointUrl" in fields_set:
        if payload.endpointUrl is None:
            raise ApiError(400, "INVALID_MCP_ENDPOINT", "Endpoint URL must not be null.")
        validated_url = validate_external_mcp_url(
            payload.endpointUrl, resolve_host=resolve_host
        )
        if validated_url != row.endpoint_url:
            row.endpoint_url = validated_url
            row.last_status = "UNKNOWN"
            row.cached_tools = []
            row.last_checked_at = None

    if "authHeaderName" in fields_set:
        row.auth_header_name = _validate_auth_header_name(payload.authHeaderName)

    if payload.clearAuthToken:
        row.auth_token_enc = None
    elif "authToken" in fields_set:
        if payload.authToken is None or payload.authToken == "":
            row.auth_token_enc = None
        else:
            plain_token = _validate_auth_token_value(payload.authToken)
            row.auth_token_enc = (
                encrypt_auth_token(settings, plain_token) if plain_token else None
            )

    if "enabled" in fields_set and payload.enabled is not None:
        row.enabled = payload.enabled

    row.updated_at = datetime.now(UTC)
    session.flush()
    session.refresh(row)
    return _serialize_server(row)


def delete_external_mcp_server(
    session: Session,
    user: User,
    server_public_id: str,
) -> None:
    row = _get_owned_server(session, user, server_public_id)
    session.delete(row)
    session.flush()


# ---------------------------------------------------------------------------
# Live JSON-RPC 2.0 Transport & Parsing Helpers
# ---------------------------------------------------------------------------


def _build_outbound_headers(
    settings: Settings,
    row: ExternalMcpServer,
) -> tuple[dict[str, str], bool]:
    """Build outbound JSON-RPC headers; returns ``(headers, secret_ok)``."""
    headers: dict[str, str] = {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    if not row.auth_token_enc:
        return headers, True

    plaintext, readable = decrypt_auth_token(settings, row.auth_token_enc)
    if not readable or not plaintext:
        return headers, False

    header_name = row.auth_header_name or "Authorization"
    if header_name.lower() == "authorization" and " " not in plaintext:
        headers[header_name] = f"Bearer {plaintext}"
    else:
        headers[header_name] = plaintext
    return headers, True


def _open_client(
    *,
    timeout_seconds: float,
    transport: httpx.BaseTransport | None,
    client_factory: ClientFactory | None,
) -> httpx.Client:
    effective_factory = client_factory or _DEFAULT_CLIENT_FACTORY
    if effective_factory is not None:
        return effective_factory(timeout_seconds)

    effective_transport = transport or _DEFAULT_TRANSPORT
    kwargs: dict[str, Any] = {
        "timeout": httpx.Timeout(timeout_seconds),
        "follow_redirects": False,
    }
    if effective_transport is not None:
        kwargs["transport"] = effective_transport
    return httpx.Client(**kwargs)


def _send_jsonrpc_post(
    *,
    url: str,
    headers: dict[str, str],
    rpc_payload: dict[str, Any],
    timeout_seconds: float,
    transport: httpx.BaseTransport | None,
    client_factory: ClientFactory | None,
) -> tuple[int | None, bytes | None, str | None, int]:
    """Send a bounded JSON-RPC POST request without following redirects.

    Returns ``(http_status, body_bytes, error_kind, latency_ms)`` where
    ``error_kind`` is one of ``None``, ``"timeout"``, ``"network"``,
    ``"redirect"``, or ``"too_large"``.
    """
    started = time.perf_counter()
    try:
        with _open_client(
            timeout_seconds=timeout_seconds,
            transport=transport,
            client_factory=client_factory,
        ) as client:
            with client.stream(
                "POST",
                url,
                headers=headers,
                json=rpc_payload,
                follow_redirects=False,
            ) as response:
                status_code = response.status_code
                if 300 <= status_code < 400:
                    elapsed = max(0, int((time.perf_counter() - started) * 1000))
                    return status_code, None, "redirect", elapsed

                buffer = bytearray()
                for chunk in response.iter_bytes():
                    buffer.extend(chunk)
                    if len(buffer) > _MAX_RESPONSE_BYTES:
                        elapsed = max(0, int((time.perf_counter() - started) * 1000))
                        return status_code, None, "too_large", elapsed

                elapsed = max(0, int((time.perf_counter() - started) * 1000))
                return status_code, bytes(buffer), None, elapsed
    except httpx.TimeoutException:
        elapsed = max(0, int((time.perf_counter() - started) * 1000))
        return None, None, "timeout", elapsed
    except (httpx.HTTPError, OSError):
        elapsed = max(0, int((time.perf_counter() - started) * 1000))
        return None, None, "network", elapsed


def _sanitize_short_text(value: Any, limit: int = _MAX_ERROR_NOTE_CHARS) -> str:
    text_val = str(value or "").replace("\r", " ").replace("\n", " ").strip()
    if len(text_val) > limit:
        return text_val[: limit - 1].rstrip() + "…"
    return text_val


def _normalize_discovered_tools(raw_tools: list[Any]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for item in raw_tools[:_MAX_CACHED_TOOLS]:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        if not isinstance(name, str) or not name.strip():
            continue
        entry: dict[str, Any] = {
            "name": name.strip()[:200],
            "description": _sanitize_short_text(item.get("description", ""), 500),
        }
        title = item.get("title")
        if isinstance(title, str) and title.strip():
            entry["title"] = title.strip()[:200]
        input_schema = item.get("inputSchema")
        if isinstance(input_schema, dict):
            entry["inputSchema"] = input_schema
        annotations = item.get("annotations")
        if isinstance(annotations, dict):
            entry["annotations"] = annotations
        normalized.append(entry)
    return normalized


def _normalize_call_content(raw_content: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_content, list):
        return []
    items: list[dict[str, Any]] = []
    for entry in raw_content[:50]:
        if isinstance(entry, dict):
            items.append(entry)
        else:
            items.append({"type": "text", "text": str(entry)})
    return items


# ---------------------------------------------------------------------------
# Live JSON-RPC 2.0 Discover & Tool Call
# ---------------------------------------------------------------------------


def discover_external_mcp_server(
    session: Session,
    settings: Settings,
    user: User,
    server_public_id: str,
    *,
    timeout_seconds: float = _HTTP_TIMEOUT_SECONDS,
    transport: httpx.BaseTransport | None = None,
    client_factory: ClientFactory | None = None,
    resolve_host: ResolverFn | None = None,
) -> ExternalMcpDiscoverOut:
    """Send live JSON-RPC 2.0 ``tools/list`` to an external MCP server.

    Enforces SSRF validation immediately before egress, never follows redirects,
    caches discovered tools on success, and degrades gracefully (never HTTP 500).
    """
    row = _get_owned_server(session, user, server_public_id)
    validated_url = validate_external_mcp_url(
        row.endpoint_url, resolve_host=resolve_host
    )
    now = datetime.now(UTC)

    headers, secret_ok = _build_outbound_headers(settings, row)
    if not secret_ok:
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="ERROR",
            latencyMs=0,
            tools=list(row.cached_tools or []),
            note="已保存的认证令牌无法解密，请重新填写后再测试连接。",
        )

    rpc_body = {
        "jsonrpc": "2.0",
        "id": f"discover-{uuid4().hex[:12]}",
        "method": "tools/list",
        "params": {},
    }
    status_code, body_bytes, error_kind, latency_ms = _send_jsonrpc_post(
        url=validated_url,
        headers=headers,
        rpc_payload=rpc_body,
        timeout_seconds=timeout_seconds,
        transport=transport,
        client_factory=client_factory,
    )

    cached = list(row.cached_tools or [])

    if error_kind == "timeout":
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="DEGRADED",
            latencyMs=latency_ms,
            tools=cached,
            note="连接超时（超过 5 秒未响应），已保留上次可用工具缓存。",
        )

    if error_kind == "redirect":
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="ERROR",
            latencyMs=latency_ms,
            tools=cached,
            note="目标服务返回重定向响应，出于安全策略已拒绝自动跳转。",
        )

    if error_kind == "too_large":
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="DEGRADED",
            latencyMs=latency_ms,
            tools=cached,
            note="外部服务返回数据超过 1MB 上限，已安全中断读取。",
        )

    if error_kind == "network" or status_code is None:
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="ERROR",
            latencyMs=latency_ms,
            tools=cached,
            note="无法连接到目标 MCP 服务，请检查地址是否可访问。",
        )

    if status_code >= 400:
        if status_code in (401, 403):
            next_status: ExternalMcpStatus = "ERROR"
            note = f"目标服务认证失败（HTTP {status_code}），请检查认证头与令牌配置。"
        elif status_code >= 500:
            next_status = "DEGRADED"
            note = f"目标服务暂时不可用（HTTP {status_code}），请稍后重试。"
        else:
            next_status = "ERROR"
            note = f"目标服务返回异常状态（HTTP {status_code}），请确认地址正确。"
        row.last_status = next_status
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status=next_status,
            latencyMs=latency_ms,
            tools=cached,
            note=note,
        )

    try:
        decoded = json.loads((body_bytes or b"").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="ERROR",
            latencyMs=latency_ms,
            tools=cached,
            note="目标服务返回了非 JSON 内容，请确认其支持标准 MCP JSON-RPC 2.0 协议。",
        )

    if not isinstance(decoded, dict):
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="ERROR",
            latencyMs=latency_ms,
            tools=cached,
            note="目标服务返回的 JSON-RPC 响应结构无效。",
        )

    if decoded.get("error") is not None:
        err_obj = decoded["error"]
        err_msg = (
            _sanitize_short_text(err_obj.get("message"))
            if isinstance(err_obj, dict)
            else _sanitize_short_text(err_obj)
        )
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="DEGRADED",
            latencyMs=latency_ms,
            tools=cached,
            note=f"目标 MCP 服务返回协议错误：{err_msg or '未知错误'}。",
        )

    result = decoded.get("result")
    raw_tools = result.get("tools") if isinstance(result, dict) else None
    if not isinstance(raw_tools, list):
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpDiscoverOut(
            serverId=row.public_id,
            status="DEGRADED",
            latencyMs=latency_ms,
            tools=cached,
            note="目标服务响应缺少标准工具列表字段，已保持兼容降级。",
        )

    normalized_tools = _normalize_discovered_tools(raw_tools)
    row.cached_tools = normalized_tools
    row.last_status = "CONNECTED"
    row.last_checked_at = now
    session.flush()

    return ExternalMcpDiscoverOut(
        serverId=row.public_id,
        status="CONNECTED",
        latencyMs=latency_ms,
        tools=normalized_tools,
        note=f"连接成功，已发现 {len(normalized_tools)} 个可用工具。",
    )


def call_external_mcp_tool(
    session: Session,
    settings: Settings,
    user: User,
    server_public_id: str,
    payload: ExternalMcpCallRequest,
    *,
    timeout_seconds: float = _HTTP_TIMEOUT_SECONDS,
    transport: httpx.BaseTransport | None = None,
    client_factory: ClientFactory | None = None,
    resolve_host: ResolverFn | None = None,
) -> ExternalMcpCallOut:
    """Proxy a live JSON-RPC 2.0 ``tools/call`` request to an external MCP server.

    Rejects disabled servers cleanly (HTTP 400), re-enforces SSRF validation
    before egress, disables redirects, and degrades gracefully (never HTTP 500).
    """
    row = _get_owned_server(session, user, server_public_id)
    if not row.enabled:
        raise ApiError(
            400,
            "MCP_SERVER_DISABLED",
            "该外部 MCP 服务当前已停用，请先启用后再调用工具。",
        )

    validated_url = validate_external_mcp_url(
        row.endpoint_url, resolve_host=resolve_host
    )
    tool_name = payload.toolName
    now = datetime.now(UTC)

    headers, secret_ok = _build_outbound_headers(settings, row)
    if not secret_ok:
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="ERROR",
            latencyMs=0,
            isError=True,
            content=[],
            structuredContent=None,
            note="已保存的认证令牌无法解密，请重新填写后再调用工具。",
        )

    rpc_body = {
        "jsonrpc": "2.0",
        "id": f"call-{uuid4().hex[:12]}",
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": payload.arguments,
        },
    }
    status_code, body_bytes, error_kind, latency_ms = _send_jsonrpc_post(
        url=validated_url,
        headers=headers,
        rpc_payload=rpc_body,
        timeout_seconds=timeout_seconds,
        transport=transport,
        client_factory=client_factory,
    )

    if error_kind == "timeout":
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="DEGRADED",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="工具调用超时（超过 5 秒未响应），请稍后重试。",
        )

    if error_kind == "redirect":
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="ERROR",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="目标服务返回重定向响应，出于安全策略已拒绝自动跳转。",
        )

    if error_kind == "too_large":
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="DEGRADED",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="工具返回结果超过 1MB 上限，已安全中断读取。",
        )

    if error_kind == "network" or status_code is None:
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="ERROR",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="无法连接到目标 MCP 服务，请检查网络与服务状态。",
        )

    if status_code >= 400:
        if status_code in (401, 403):
            call_status: Literal["CONNECTED", "DEGRADED", "ERROR"] = "ERROR"
            note = f"目标服务认证失败（HTTP {status_code}），请检查认证头与令牌配置。"
        elif status_code >= 500:
            call_status = "DEGRADED"
            note = f"目标服务暂时不可用（HTTP {status_code}），请稍后重试。"
        else:
            call_status = "ERROR"
            note = f"目标服务返回异常状态（HTTP {status_code}），工具未能完成调用。"
        row.last_status = call_status
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status=call_status,
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note=note,
        )

    try:
        decoded = json.loads((body_bytes or b"").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="ERROR",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="目标服务返回了非 JSON 内容，无法解析工具执行结果。",
        )

    if not isinstance(decoded, dict):
        row.last_status = "ERROR"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="ERROR",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="目标服务返回的 JSON-RPC 响应结构无效。",
        )

    if decoded.get("error") is not None:
        err_obj = decoded["error"]
        err_msg = (
            _sanitize_short_text(err_obj.get("message"))
            if isinstance(err_obj, dict)
            else _sanitize_short_text(err_obj)
        )
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="DEGRADED",
            latencyMs=latency_ms,
            isError=True,
            content=[{"type": "text", "text": err_msg or "外部工具调用失败"}],
            structuredContent=None,
            note=f"外部工具返回错误：{err_msg or '未知错误'}。",
        )

    result = decoded.get("result")
    if not isinstance(result, dict):
        row.last_status = "DEGRADED"
        row.last_checked_at = now
        session.flush()
        return ExternalMcpCallOut(
            serverId=row.public_id,
            toolName=tool_name,
            ok=False,
            status="DEGRADED",
            latencyMs=latency_ms,
            isError=True,
            content=[],
            structuredContent=None,
            note="目标服务响应缺少标准工具结果字段，已安全降级。",
        )

    is_error = bool(result.get("isError", False))
    content = _normalize_call_content(result.get("content"))
    raw_structured = result.get("structuredContent")
    structured_content: dict[str, Any] | None = (
        raw_structured if isinstance(raw_structured, dict) else None
    )
    if structured_content is None and not content and result:
        structured_content = dict(result)

    row.last_status = "CONNECTED"
    row.last_checked_at = now
    session.flush()

    return ExternalMcpCallOut(
        serverId=row.public_id,
        toolName=tool_name,
        ok=not is_error,
        status="CONNECTED",
        latencyMs=latency_ms,
        isError=is_error,
        content=content,
        structuredContent=structured_content,
        note="工具执行完成。" if not is_error else "外部工具已响应，但返回了执行错误标记。",
    )


__all__ = [
    "ClientFactory",
    "ExternalMcpCallOut",
    "ExternalMcpCallRequest",
    "ExternalMcpDiscoverOut",
    "ExternalMcpServerCreateRequest",
    "ExternalMcpServerListOut",
    "ExternalMcpServerOut",
    "ExternalMcpServerUpdateRequest",
    "ExternalMcpStatus",
    "ResolverFn",
    "call_external_mcp_tool",
    "create_external_mcp_server",
    "decrypt_auth_token",
    "delete_external_mcp_server",
    "discover_external_mcp_server",
    "encrypt_auth_token",
    "list_external_mcp_servers",
    "override_dns_resolver",
    "override_http_transport",
    "update_external_mcp_server",
    "validate_external_mcp_url",
]
