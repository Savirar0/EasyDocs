from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError
import http.client
import ipaddress
import socket
import ssl
import threading
import time
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, urlunsplit


MAX_HTML_BYTES = 64 * 1024
FETCH_TIMEOUT_SECONDS = 4.5
MAX_REDIRECTS = 5
_DNS_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="link-preview-dns")
_DNS_SLOTS = threading.BoundedSemaphore(4)
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


class UnsafeLinkError(ValueError):
    """Raised when a URL targets a disallowed scheme or network address."""


class MetadataFetchError(Exception):
    """Raised when public link metadata cannot be fetched."""


class _MetadataParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.title_parts = []
        self.in_title = False
        self.icons = []

    def handle_starttag(self, tag, attrs):
        attributes = {key.lower(): value or "" for key, value in attrs}
        if tag.lower() == "meta":
            key = (
                attributes.get("property", "").lower()
                or attributes.get("name", "").lower()
            )
            content = attributes.get("content", "").strip()
            if key and content and key not in self.meta:
                self.meta[key] = content
        elif tag.lower() == "title":
            self.in_title = True
        elif tag.lower() == "link":
            rel = attributes.get("rel", "").lower().split()
            href = attributes.get("href", "").strip()
            if href and (
                "icon" in rel
                or "apple-touch-icon" in rel
                or "apple-touch-icon-precomposed" in rel
            ):
                self.icons.append(href)

    def handle_endtag(self, tag):
        if tag.lower() == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title and data.strip():
            self.title_parts.append(data.strip())


def _fallback_favicon(hostname):
    return f"https://www.google.com/s2/favicons?domain={hostname}&sz=64"


def _normalize_resource_url(base_url, raw_url):
    normalized = urljoin(base_url, raw_url)
    if len(normalized) > 2048:
        return None

    try:
        parsed = urlsplit(normalized)
    except ValueError:
        return None
    if (
        parsed.scheme.lower() not in {"http", "https"}
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
    ):
        return None
    try:
        resource_ip = ipaddress.ip_address(parsed.hostname)
    except ValueError:
        resource_ip = None
    if resource_ip is not None and not resource_ip.is_global:
        return None
    return normalized


def fallback_metadata(url):
    hostname = urlsplit(url).hostname or "Website"
    return {
        "title": hostname,
        "description": "",
        "preview_image": None,
        "favicon_url": _fallback_favicon(hostname),
    }


def _resolve_public_address(hostname, port, deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0 or not _DNS_SLOTS.acquire(timeout=max(remaining, 0)):
        raise MetadataFetchError("Website DNS lookup timed out.")

    try:
        future = _DNS_EXECUTOR.submit(
            socket.getaddrinfo,
            hostname,
            port,
            type=socket.SOCK_STREAM,
        )
    except RuntimeError as error:
        _DNS_SLOTS.release()
        raise MetadataFetchError("Website DNS lookup is unavailable.") from error
    future.add_done_callback(lambda _: _DNS_SLOTS.release())
    try:
        records = future.result(timeout=remaining)
    except FutureTimeoutError as error:
        raise MetadataFetchError("Website DNS lookup timed out.") from error
    except socket.gaierror as error:
        raise MetadataFetchError("The website host could not be resolved.") from error

    addresses = []
    for record in records:
        address = record[4][0].split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(address)
        except ValueError as error:
            raise UnsafeLinkError("The website host resolved to an invalid address.") from error
        if not ip.is_global:
            raise UnsafeLinkError("Private and non-public network addresses are not allowed.")
        if address not in addresses:
            addresses.append(address)

    if not addresses:
        raise MetadataFetchError("The website host did not resolve to an address.")
    return addresses[0]


def _parse_public_url(url, deadline):
    if len(url) > 2048:
        raise UnsafeLinkError("The website URL is too long.")
    try:
        parsed = urlsplit(url)
        hostname = parsed.hostname
        port = parsed.port
    except ValueError as error:
        raise UnsafeLinkError("The website URL is invalid.") from error

    if (
        parsed.scheme.lower() not in {"http", "https"}
        or not hostname
        or parsed.username is not None
        or parsed.password is not None
    ):
        raise UnsafeLinkError("Only public HTTP and HTTPS website URLs are allowed.")

    try:
        hostname = hostname.rstrip(".").encode("idna").decode("ascii").lower()
    except UnicodeError as error:
        raise UnsafeLinkError("The website URL has an invalid host name.") from error
    default_port = 443 if parsed.scheme.lower() == "https" else 80
    if port is not None and port != default_port:
        raise UnsafeLinkError("Only standard HTTP and HTTPS ports are allowed.")
    port = port or default_port
    if not 1 <= port <= 65535:
        raise UnsafeLinkError("The website URL has an invalid port.")

    address = _resolve_public_address(hostname, port, deadline)
    path = parsed.path or "/"
    target = urlunsplit(("", "", path, parsed.query, ""))
    return parsed, hostname, port, address, target


class _PinnedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, hostname, port, address, deadline):
        super().__init__(hostname, port, timeout=FETCH_TIMEOUT_SECONDS)
        self._address = address
        self._deadline = deadline

    def connect(self):
        remaining = self._deadline - time.monotonic()
        if remaining <= 0:
            raise socket.timeout("Link preview request timed out.")
        self.sock = socket.create_connection(
            (self._address, self.port),
            timeout=min(remaining, FETCH_TIMEOUT_SECONDS),
        )


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, hostname, port, address, deadline):
        super().__init__(
            hostname,
            port,
            timeout=FETCH_TIMEOUT_SECONDS,
            context=ssl.create_default_context(),
        )
        self._address = address
        self._deadline = deadline

    def connect(self):
        remaining = self._deadline - time.monotonic()
        if remaining <= 0:
            raise socket.timeout("Link preview request timed out.")
        raw_socket = socket.create_connection(
            (self._address, self.port),
            timeout=min(remaining, FETCH_TIMEOUT_SECONDS),
        )
        try:
            self.sock = self._context.wrap_socket(
                raw_socket,
                server_hostname=self.host,
            )
        except (OSError, ssl.SSLError):
            raw_socket.close()
            raise


def _fetch_html(url):
    deadline = time.monotonic() + FETCH_TIMEOUT_SECONDS
    current_url = url

    for redirect_count in range(MAX_REDIRECTS + 1):
        try:
            parsed, hostname, port, address, target = _parse_public_url(
                current_url,
                deadline,
            )
        except UnsafeLinkError as error:
            if redirect_count == 0:
                raise
            raise MetadataFetchError(
                "A redirect to a private or non-public address was blocked."
            ) from error
        connection_class = (
            _PinnedHTTPSConnection
            if parsed.scheme.lower() == "https"
            else _PinnedHTTPConnection
        )
        connection = connection_class(hostname, port, address, deadline)
        try:
            connection.request(
                "GET",
                target,
                headers={
                    "Accept": "text/html,application/xhtml+xml;q=0.9",
                    "User-Agent": USER_AGENT,
                    "Connection": "close",
                },
            )
            if connection.sock:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise socket.timeout("Link preview request timed out.")
                connection.sock.settimeout(min(remaining, FETCH_TIMEOUT_SECONDS))
            response = connection.getresponse()

            if response.status in {301, 302, 303, 307, 308}:
                location = response.getheader("Location")
                if not location or redirect_count == MAX_REDIRECTS:
                    raise MetadataFetchError("The website exceeded the redirect limit.")
                current_url = urljoin(current_url, location)
                continue

            if response.status < 200 or response.status >= 300:
                raise MetadataFetchError(
                    f"The website returned HTTP {response.status}."
                )

            content_type = response.getheader("Content-Type", "").lower()
            if "text/html" not in content_type and "application/xhtml+xml" not in content_type:
                raise MetadataFetchError("The website did not return an HTML page.")

            if connection.sock:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise socket.timeout("Link preview request timed out.")
                connection.sock.settimeout(min(remaining, FETCH_TIMEOUT_SECONDS))
            body = response.read(MAX_HTML_BYTES)
            charset = response.headers.get_content_charset() or "utf-8"
            try:
                html = body.decode(charset, errors="replace")
            except LookupError:
                html = body.decode("utf-8", errors="replace")
            return html, current_url
        finally:
            connection.close()

    raise MetadataFetchError("The website exceeded the redirect limit.")


def fetch_link_metadata(url):
    try:
        html, final_url = _fetch_html(url)
        parser = _MetadataParser()
        parser.feed(html)

        hostname = urlsplit(final_url).hostname or "Website"
        meta = parser.meta
        title = (
            meta.get("og:title")
            or meta.get("twitter:title")
            or " ".join(parser.title_parts)
            or hostname
        )
        description = (
            meta.get("og:description")
            or meta.get("twitter:description")
            or meta.get("description")
            or ""
        )
        raw_image = meta.get("og:image") or meta.get("twitter:image")
        raw_icon = parser.icons[0] if parser.icons else None
        favicon_url = (
            _normalize_resource_url(final_url, raw_icon)
            if raw_icon
            else None
        )

        return {
            "url": final_url,
            "title": title[:500],
            "description": description,
            "preview_image": (
                _normalize_resource_url(final_url, raw_image)
                if raw_image
                else None
            ),
            "favicon_url": favicon_url or _fallback_favicon(hostname),
        }
    except (MetadataFetchError, UnsafeLinkError):
        raise
    except (
        http.client.HTTPException,
        OSError,
        ssl.SSLError,
        UnicodeError,
        ValueError,
    ) as error:
        raise MetadataFetchError("The website preview could not be fetched.") from error
