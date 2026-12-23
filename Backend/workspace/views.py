from django.shortcuts import get_object_or_404, render
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework import status
from rest_framework.response import Response
from django.contrib.auth.models import User
from django.db.models import Count
from curl_cffi import requests
from curl_cffi.requests.exceptions import RequestException, Timeout
from ddgs import DDGS
from ddgs.exceptions import DDGSException
from django.http import HttpResponse
from django.utils.decorators import method_decorator
from django.views.decorators.clickjacking import xframe_options_exempt
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken
import logging
from urllib.parse import urlsplit
from .link_metadata import (
    UnsafeLinkError,
)
from .models import Asset, Board, BrowserTabs, Galaxy
from .access import accessible_boards
from .serializers import (
    AssetSerializer,
    BrowserTabsSerializer,
    GalaxySerializer,
    BoardSerializer,
)
import html
import ipaddress
import json
import re
import socket
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit, urlunsplit
logger = logging.getLogger(__name__)


def validate_public_url(raw_url):
    if not isinstance(raw_url, str) or not raw_url.strip():
        raise ValueError("A valid URL is required.")

    cleaned_url = raw_url.strip()
    try:
        parts = urlsplit(cleaned_url)
        hostname = parts.hostname
        raw_port = parts.port
    except ValueError:
        raise ValueError("This URL is not valid.")

    scheme = parts.scheme.lower()
    if scheme not in {"http", "https"} or not hostname:
        raise ValueError("Only public HTTP and HTTPS URLs are allowed.")

    if parts.username is not None or parts.password is not None:
        raise ValueError("Credentials in URLs are not allowed.")

    default_port = 443 if scheme == "https" else 80
    if raw_port is not None and raw_port != default_port:
        raise ValueError("Only standard HTTP (80) and HTTPS (443) ports are allowed.")

    port = raw_port or default_port

    try:
        records = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError("Could not resolve website host.")

    if not records:
        raise ValueError("Website host did not resolve to any IP address.")

    for record in records:
        ip_str = record[4][0].split("%", 1)[0]
        if not ipaddress.ip_address(ip_str).is_global:
            raise ValueError("Cannot access this URL as it is not a public address.")

    return cleaned_url


def prepare_target_url(clean_url):
    parts = urlsplit(clean_url)
    hostname = (parts.hostname or "").lower()

    if hostname in {"reddit.com", "www.reddit.com"}:
        return urlunsplit((
            parts.scheme,
            "old.reddit.com",
            parts.path,
            parts.query,
            "",
        ))

    return clean_url


def extract_search_query(raw_url):
    try:
        parts = urlsplit(raw_url)
    except ValueError:
        return None
    hostname = (parts.hostname or "").lower()
    params = parse_qs(parts.query, keep_blank_values=True)

    is_google = bool(re.fullmatch(
        r"(?:www\.)?google\.[a-z]{2,}(?:\.[a-z]{2,})?",
        hostname,
    ))
    is_search_engine = (
        is_google
        or hostname in {
            "duckduckgo.com",
            "www.duckduckgo.com",
            "html.duckduckgo.com",
            "lite.duckduckgo.com",
            "mojeek.com",
            "www.mojeek.com",
        }
    )
    is_search_path = parts.path in {"", "/", "/search", "/html", "/html/", "/lite", "/lite/"}

    if not is_search_engine or (not is_search_path and "q" not in params):
        return None

    return (params.get("q") or [""])[0].strip()


def render_local_search_html(query):
    results = []
    error_message = ""
    if query:
        try:
            results = list(DDGS().text(query, max_results=12))
        except DDGSException:
            error_message = "Search is temporarily unavailable. Please try again shortly."
        except Exception:
            error_message = "Search is temporarily unavailable. Please try again shortly."

    escaped_query = html.escape(query, quote=True)
    if error_message:
        cards = f'<p class="notice">{html.escape(error_message)}</p>'
    elif query and not results:
        cards = '<p class="notice">No results found.</p>'
    else:
        cards = "".join(
            "<article class=\"result\">"
            f"<a class=\"url\" href=\"{html.escape(str(result.get('href', '')), quote=True)}\">{html.escape(str(result.get('href', '')))}</a>"
            f"<h2><a href=\"{html.escape(str(result.get('href', '')), quote=True)}\">{html.escape(str(result.get('title', 'Untitled result')))}</a></h2>"
            f"<p>{html.escape(str(result.get('body', '')))}</p>"
            "</article>"
            for result in results
            if result.get("href")
        )

    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Search</title><style>
body{{margin:0;background:#f8fafc;color:#1e293b;font:15px/1.5 system-ui,sans-serif}}main{{max-width:760px;margin:auto;padding:20px}}form{{display:flex;gap:8px}}input{{flex:1;min-width:0;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px}}button{{padding:10px 16px;border:0;border-radius:8px;background:#2563eb;color:#fff}}.result{{padding:16px 0;border-bottom:1px solid #e2e8f0}}h2{{margin:3px 0;font-size:18px}}a{{color:#1d4ed8}}.url{{color:#15803d;font-size:13px;word-break:break-all}}p{{margin:5px 0}}.notice{{padding:16px 0;color:#475569}}</style></head>
<body><main><form method="get" action="https://duckduckgo.com/"><input name="q" value="{escaped_query}" placeholder="Search the web" autofocus><button type="submit">Search</button></form>{cards}</main></body></html>"""




def _strip_tag_attrs(match):
    tag = match.group(0)
    return re.sub(
        r"""\s+integrity\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""",
        "",
        tag,
        flags=re.IGNORECASE,
    )


def _strip_frame_targets(match):
    tag = match.group(0)
    return re.sub(
        r"""\s+target\s*=\s*(?:"_(?:top|parent)"|'_(?:top|parent)'|_(?:top|parent))""",
        "",
        tag,
        flags=re.IGNORECASE,
    )


def html_rewriter(html_text, final_url, proxy_base_url, tab_id, token):
    # 1. Remove tags and attributes that break proxy rendering or escape the iframe
    html_text = re.sub(r"<base\b[^>]*>", "", html_text, flags=re.IGNORECASE)
    html_text = re.sub(
        r"""<meta\b[^>]*http-equiv\s*=\s*["']?(?:content-security-policy(?:-report-only)?|x-frame-options)["']?[^>]*>""",
        "",
        html_text,
        flags=re.IGNORECASE,
    )
    html_text = re.sub(
        r"""<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>""",
        "",
        html_text,
        flags=re.IGNORECASE,
    )
    html_text = re.sub(
        r"<(?:script|link)\b[^>]*>",
        _strip_tag_attrs,
        html_text,
        flags=re.IGNORECASE,
    )
    html_text = re.sub(
        r"<(?:a|form)\b[^>]*>",
        _strip_frame_targets,
        html_text,
        flags=re.IGNORECASE,
    )

    # 2. Anchor all relative CSS, image, and font URLs to the real website
    safe_base_url = html.escape(final_url, quote=True)
    base_tag = f'<base href="{safe_base_url}">'
    if re.search(r"<head\b[^>]*>", html_text, flags=re.IGNORECASE):
        html_text = re.sub(
            r"<head\b[^>]*>",
            lambda m: m.group(0) + base_tag,
            html_text,
            count=1,
            flags=re.IGNORECASE,
        )
    else:
        html_text = f"<head>{base_tag}</head>{html_text}"

    # 3. Safely serialize proxy configuration into JavaScript literals
    js_proxy_base = json.dumps(proxy_base_url).replace("</", "<\\/")
    js_tab_id = json.dumps(str(tab_id)).replace("</", "<\\/")
    js_token = json.dumps(token).replace("</", "<\\/")

    interceptor_script = rf"""
<script>
(function () {{
  const PROXY_BASE = {js_proxy_base};
  const TAB_ID = {js_tab_id};
  const TOKEN = {js_token};
  let lastActivityReport = 0;

  function reportActivity(event) {{
    if (!event.isTrusted) return;
    const now = Date.now();
    if (now - lastActivityReport < 1000) return;
    lastActivityReport = now;
    window.parent.postMessage(
      {{ type: "BROWSER_TAB_ACTIVITY", tabId: TAB_ID }},
      "*"
    );
  }}

  ["pointerdown", "keydown", "input", "wheel", "scroll", "touchstart"].forEach(
    function (eventName) {{
      document.addEventListener(eventName, reportActivity, {{
        capture: true,
        passive: true,
      }});
    }}
  );

  function normalizeTarget(rawUrl) {{
    try {{
      const parsed = new URL(rawUrl, document.baseURI);
      if (
        (parsed.hostname === "www.google.com" ||
          parsed.hostname === "google.com" ||
          parsed.hostname.endsWith(".google.co.in")) &&
        parsed.pathname === "/url"
      ) {{
        const realUrl = parsed.searchParams.get("q") || parsed.searchParams.get("url");
        if (realUrl && /^https?:\\/\\//i.test(realUrl)) {{
          return realUrl;
        }}
      }}

      if (
        (parsed.hostname === "duckduckgo.com" ||
          parsed.hostname.endsWith(".duckduckgo.com")) &&
        parsed.pathname === "/l/"
      ) {{
        const destination = parsed.searchParams.get("uddg");
        if (destination && /^https?:\/\//i.test(destination)) {{
          return destination;
        }}
      }}

      return parsed.href;
    }} catch {{
      return "";
    }}
  }}

  function navigateThroughProxy(targetUrl) {{
    if (!targetUrl || !/^https?:\\/\\//i.test(targetUrl)) return;

    window.parent.postMessage(
      {{ type: "BROWSER_TAB_NAVIGATE", tabId: TAB_ID, url: targetUrl }},
      "*"
    );

    const proxyUrl =
      PROXY_BASE +
      "?url=" + encodeURIComponent(targetUrl) +
      "&token=" + encodeURIComponent(TOKEN) +
      "&tabId=" + encodeURIComponent(TAB_ID);

    window.location.href = proxyUrl;
  }}

  try {{
    const locationPrototype = Location.prototype;
    const originalAssign = locationPrototype.assign;
    const originalReplace = locationPrototype.replace;

    locationPrototype.assign = function (url) {{
      const targetUrl = normalizeTarget(url);
      if (targetUrl) {{
        navigateThroughProxy(targetUrl);
        return;
      }}
      return originalAssign.call(this, url);
    }};

    locationPrototype.replace = function (url) {{
      const targetUrl = normalizeTarget(url);
      if (targetUrl) {{
        navigateThroughProxy(targetUrl);
        return;
      }}
      return originalReplace.call(this, url);
    }};
  }} catch {{
    // Some browsers expose Location methods as non-configurable.
  }}

  document.addEventListener(
    "click",
    function (event) {{
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {{
        return;
      }}

      const path =
        typeof event.composedPath === "function" ? event.composedPath() : [];
      const anchor =
        path.find((el) => el && el.tagName === "A" && el.hasAttribute("href")) ||
        (event.target && event.target.closest
          ? event.target.closest("a[href]")
          : null);
      if (!anchor) return;
      if (anchor.hasAttribute("download")) {{
        return;
      }}

      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        /^(javascript|mailto|tel|data):/i.test(rawHref.trim())
      ) {{
        return;
      }}

      const resolved = normalizeTarget(rawHref);
      if (!resolved) return;

      event.preventDefault();
      navigateThroughProxy(resolved);
    }},
    true
  );

  document.addEventListener(
    "submit",
    function (event) {{
      if (event.defaultPrevented) return;
      const form = event.target;
      if (!form || form.tagName !== "FORM") return;

      const method = (form.getAttribute("method") || "get").toLowerCase();

      const rawAction = form.getAttribute("action") || document.baseURI;
      let actionUrl;
      try {{
        actionUrl = new URL(rawAction, document.baseURI);
      }} catch {{
        return;
      }}

      if (method !== "get") return;

      const formData = new FormData(form);
      if (event.submitter && event.submitter.name) {{
        formData.append(event.submitter.name, event.submitter.value || "");
      }}

      actionUrl.search = "";
      formData.forEach(function (value, key) {{
        if (typeof value === "string") {{
          actionUrl.searchParams.append(key, value);
        }}
      }});

      event.preventDefault();
      navigateThroughProxy(actionUrl.toString());
    }},
    true
  );
}})();
</script>
"""

    # 4. Inject the script right before </body>
    if re.search(r"</body\s*>", html_text, flags=re.IGNORECASE):
        html_text = re.sub(
            r"</body\s*>",
            lambda m: interceptor_script + m.group(0),
            html_text,
            count=1,
            flags=re.IGNORECASE,
        )
    else:
        html_text += interceptor_script

    return html_text




# Create your views here.

class BoardListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        boards = list(accessible_boards(request.user).annotate(
            galaxy_count=Count('galaxies')
        ).values('id', 'name', 'board_type', 'galaxy_count', 'team__name'))
        for board in boards:
            board['team_name'] = board.pop('team__name')

        return Response(boards, status=status.HTTP_200_OK)


class BoardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, board_id=None):
        if board_id:
            board = get_object_or_404(accessible_boards(request.user), id=board_id)
        else:
            board = get_object_or_404(
                accessible_boards(request.user),
                owner=request.user,
                board_type=Board.boardTypeChoices.primary,
            )

        galaxies = Galaxy.objects.filter(board=board).prefetch_related(
            'assets',
            'browsertabs',
        )

        galaxies_response = []
        for g in galaxies:
            assets = [
                {
                    "id": asset.id, 
                    "name": asset.title, 
                    "file": asset.file.url if asset.file else None, 
                    "x_position": asset.x_position, 
                    "y_position": asset.y_position, 
                    "width": asset.width,
                    "height": asset.height,
                    "uploaded_by": asset.uploaded_by.id if asset.uploaded_by else None,
                } 
                for asset in g.assets.all()
            ]
            browser_tabs = BrowserTabsSerializer(
                g.browsertabs.all(),
                many=True,
            ).data
            galaxies_response.append({
                "id": g.id,
                "name": g.name,
                "x_position": g.x_position,
                "y_position": g.y_position,
                "width": g.width,
                "height": g.height,
                "assets": assets,
                "browsertabs": browser_tabs,
            })

        board_browser_tabs = BrowserTabsSerializer(
            BrowserTabs.objects.filter(board=board, galaxy__isnull=True),
            many=True,
        ).data

        return Response({
            "team": board.team.name if board.team_id else None,
            "id": board.id,
            "board": board.name,
            "board_type": board.board_type,
            "galaxies": galaxies_response,
            "browsertabs": board_browser_tabs,
        }, status=status.HTTP_200_OK)

class AssetView(APIView):
    permission_classes = [IsAuthenticated]
    def post(self, request):
        serializer = AssetSerializer(data=request.data, context={"request": request})
        if serializer.is_valid():
            serializer.save(uploaded_by=request.user)
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_201_CREATED)

        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        asset_instance = get_object_or_404(
            Asset,
            id=pk,
            galaxy__board__in=accessible_boards(request.user),
        )
        serializer = AssetSerializer(
            asset_instance,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        if serializer.is_valid():
            serializer.save(uploaded_by=request.user)
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_200_OK)
        
        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        asset_instance = get_object_or_404(
            Asset,
            id=pk,
            galaxy__board__in=accessible_boards(request.user),
        )
        asset_instance.file.delete(save=False)  
        asset_instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
        
class GalaxyView(APIView):
    permission_classes = [IsAuthenticated]
    def post(self, request):
        serializer = GalaxySerializer(data=request.data, context={"request": request})
        if serializer.is_valid():
            serializer.save()
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_201_CREATED)
        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        galaxy_instance = get_object_or_404(
            Galaxy,
            id=pk,
            board__in=accessible_boards(request.user),
        )
        serializer = GalaxySerializer(
            galaxy_instance,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        if serializer.is_valid():
            serializer.save()
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_200_OK)
        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        galaxy_instance = get_object_or_404(
            Galaxy,
            id=pk,
            board__in=accessible_boards(request.user),
        )
        galaxy_instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

class BrowserTabsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = BrowserTabsSerializer(
            data=request.data,
            context={"request": request},
        )
        if serializer.is_valid():
            url = serializer.validated_data.get("url")
            if url:
                try:
                    validate_public_url(url)
                except ValueError as error:
                    return Response(
                        {"Success": "False", "errors": {"url": [str(error)]}},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            browser_tab = serializer.save(created_by=request.user)
            browser_tab.default_width = browser_tab.width
            browser_tab.default_height = browser_tab.height
            browser_tab.save(update_fields=["default_width", "default_height"])

            serializer = BrowserTabsSerializer(
                browser_tab,
                context={"request": request},
            )
            return Response(
                {"Success": "True", "data": serializer.data},
                status=status.HTTP_201_CREATED,
            )

        return Response(
            {"Success": "False", "errors": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    def patch(self, request, pk):
        browser_tab = get_object_or_404(
            BrowserTabs,
            id=pk,
            board__in=accessible_boards(request.user),
        )
        serializer = BrowserTabsSerializer(
            browser_tab,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        if serializer.is_valid():
            url = serializer.validated_data.get("url")
            if "url" in serializer.validated_data and url:
                try:
                    validate_public_url(url)
                except ValueError as error:
                    return Response(
                        {"Success": "False", "errors": {"url": [str(error)]}},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            serializer.save()
            return Response(
                {"Success": "True", "data": serializer.data},
                status=status.HTTP_200_OK,
            )

        return Response(
            {"Success": "False", "errors": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    def delete(self, request, pk):
        browser_tab = get_object_or_404(
            BrowserTabs,
            id=pk,
            board__in=accessible_boards(request.user),
        )
        browser_tab.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    

MAX_PROXY_BYTES = 3 * 1024 * 1024  # 3 MB cap
MAX_PROXY_REDIRECTS = 5
PROXY_USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def proxy_blocked_response():
    response = HttpResponse(
        """
        <!doctype html>
        <html><head><title>Website temporarily unavailable</title></head>
        <body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f8fafc;color:#334155;">
          <main style="max-width:34rem;padding:2rem;text-align:center;">
            <h1 style="margin:0 0 .75rem;font-size:1.25rem;">Website temporarily unavailable</h1>
            <p style="margin:0;line-height:1.5;">This website blocked or rate-limited the preview. Try again shortly or open it in a new tab.</p>
          </main>
        </body></html>
        """,
        status=200,
        content_type="text/html; charset=utf-8",
    )
    response["Referrer-Policy"] = "no-referrer"
    response["Cache-Control"] = "no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


@method_decorator(xframe_options_exempt, name="dispatch")
class BrowserTabProxyView(APIView):
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        # 1. Authenticate using the ?token= query param
        raw_token = request.GET.get("token", "").strip()
        if not raw_token:
            return HttpResponse("Missing authentication token.", status=401)
        try:
            AccessToken(raw_token)
        except TokenError:
            return HttpResponse("Invalid or expired token.", status=401)

        raw_url = request.GET.get("url", "").strip()
        tab_id = request.GET.get("tabId", "preview").strip()
        search_query = extract_search_query(raw_url)
        if search_query is not None:
            proxy_base_url = request.build_absolute_uri(request.path)
            final_url = f"https://duckduckgo.com/?{urlencode({'q': search_query})}"
            response = HttpResponse(
                html_rewriter(
                    html_text=render_local_search_html(search_query),
                    final_url=final_url,
                    proxy_base_url=proxy_base_url,
                    tab_id=tab_id,
                    token=raw_token,
                ),
                status=200,
                content_type="text/html; charset=utf-8",
            )
            response["Referrer-Policy"] = "no-referrer"
            response["Cache-Control"] = "no-store"
            response["X-Content-Type-Options"] = "nosniff"
            return response

        # 2. Validate and normalize the requested URL
        try:
            current_url = prepare_target_url(validate_public_url(raw_url))
        except ValueError as error:
            return HttpResponse(str(error), status=400)

        headers = {
            "User-Agent": PROXY_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        }

        # 3. Fetch upstream and manually follow redirects so each hop is SSRF-checked
        try:
            upstream = None
            for _ in range(MAX_PROXY_REDIRECTS + 1):
                upstream = requests.get(
                    current_url,
                    headers=headers,
                    timeout=8,
                    allow_redirects=False,
                    stream=True,
                    impersonate="chrome",
                )

                if upstream.status_code in {301, 302, 303, 307, 308}:
                    location = upstream.headers.get("Location")
                    upstream.close()
                    if not location:
                        return HttpResponse("Invalid redirect response.", status=502)
                    next_url = urljoin(current_url, location)
                    try:
                        current_url = prepare_target_url(validate_public_url(next_url))
                    except ValueError as error:
                        return HttpResponse(str(error), status=400)
                    continue

                break
            else:
                return HttpResponse("Too many redirects.", status=502)

            if upstream.status_code in {403, 429, 503}:
                upstream.close()
                return proxy_blocked_response()

            # 4. Read the response body in chunks up to MAX_PROXY_BYTES
            chunks = []
            total_bytes = 0
            try:
                for chunk in upstream.iter_content(chunk_size=65536):
                    if not chunk:
                        continue
                    total_bytes += len(chunk)
                    if total_bytes > MAX_PROXY_BYTES:
                        return HttpResponse("Page exceeds maximum allowed size.", status=413)
                    chunks.append(chunk)
            finally:
                upstream.close()

            raw_body = b"".join(chunks)
            content_type = upstream.headers.get("Content-Type", "text/html")

            # 5. Rewrite HTML responses; pass non-HTML (images/PDFs) through untouched
            if "text/html" in content_type.lower():
                encoding = upstream.encoding or "utf-8"
                try:
                    html_text = raw_body.decode(encoding, errors="replace")
                except LookupError:
                    html_text = raw_body.decode("utf-8", errors="replace")

                proxy_base_url = request.build_absolute_uri(request.path)
                rewritten = html_rewriter(
                    html_text=html_text,
                    final_url=current_url,
                    proxy_base_url=proxy_base_url,
                    tab_id=tab_id,
                    token=raw_token,
                )
                response = HttpResponse(
                    rewritten,
                    status=upstream.status_code,
                    content_type="text/html; charset=utf-8",
                )
            else:
                response = HttpResponse(
                    raw_body,
                    status=upstream.status_code,
                    content_type=content_type,
                )

            # 6. Lock down outgoing headers without copying upstream X-Frame-Options/CSP
            response["Referrer-Policy"] = "no-referrer"
            response["Cache-Control"] = "no-store"
            response["X-Content-Type-Options"] = "nosniff"
            return response

        except Timeout:
            return HttpResponse("The target website timed out.", status=504)
        except RequestException as error:
            return HttpResponse(f"Could not reach website: {error}", status=502)
