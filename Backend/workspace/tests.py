from django.contrib.auth.models import User
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient, APIRequestFactory
from unittest.mock import Mock, patch

from accounts.models import Team, UserProfile
from .link_metadata import (
    MetadataFetchError,
    UnsafeLinkError,
    fetch_link_metadata,
)
from .models import Board, BrowserTabs, Galaxy
from .views import (
    can_direct_embed,
    extract_search_query,
    fetch_reddit_json,
    html_rewriter,
    inspect_browser_tab_url,
    is_reddit_auth_route,
    is_empty_spa_shell,
    reddit_json_url,
    reddit_rss_url,
    render_local_search_html,
    render_reddit_html,
    render_reddit_rss_html,
    browser_tab_message_response,
    BrowserTabProxyView,
)


class BrowserTabProxyHelperTests(SimpleTestCase):
    def test_proxy_routes_fragment_links_through_browser_tab_navigation(self):
        rewritten = html_rewriter(
            '<html><head></head><body><a href="#Terminology">Terminology</a></body></html>',
            'https://en.wikipedia.org/wiki/Duck#Domestication',
            'https://easydocs.example/api/workspace/board/browsertabs/proxy/',
            'example-tab',
            'token',
        )

        self.assertNotIn('rawHref.startsWith("#")', rewritten)
        self.assertIn('const resolved = normalizeTarget(rawHref);', rewritten)
        self.assertIn('type: "BROWSER_TAB_NAVIGATE"', rewritten)
        self.assertIn('window.addEventListener("hashchange"', rewritten)
        self.assertIn('window.addEventListener(\n    "click"', rewritten)
        self.assertIn(r'/^https?:\/\//i.test(realUrl)', rewritten)
        self.assertIn(r'/^https?:\/\//i.test(targetUrl)', rewritten)

    def test_google_homepage_uses_clean_local_search_form(self):
        self.assertEqual(extract_search_query('https://www.google.com/'), '')
        self.assertEqual(extract_search_query('https://www.google.com/?q='), '')
        self.assertEqual(
            extract_search_query('https://www.google.com/search?q=weather'),
            'weather',
        )
        search_page = render_local_search_html('')
        self.assertIn('placeholder="Search the web"', search_page)
        self.assertNotIn('No results found.', search_page)

    def test_direct_embed_detection_respects_frame_restrictions(self):
        self.assertTrue(can_direct_embed({}))
        self.assertFalse(can_direct_embed({'X-Frame-Options': 'SAMEORIGIN'}))
        self.assertFalse(
            can_direct_embed({
                'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self'",
            })
        )
        self.assertTrue(
            can_direct_embed({
                'Content-Security-Policy': 'default-src self; frame-ancestors *',
            })
        )
        self.assertFalse(
            can_direct_embed(
                {},
                'https://app.example:443/page',
                {'https://app.example'},
            )
        )

    def test_inspection_selects_direct_proxy_or_offload_safely(self):
        public_dns = patch(
            'workspace.views.socket.getaddrinfo',
            return_value=[(2, 1, 6, '', ('93.184.216.34', 443))],
        )
        direct_response = Mock(status_code=200, headers={})
        direct_response.close = Mock()
        with (
            public_dns,
            patch('workspace.views.requests.get', return_value=direct_response),
        ):
            mode, resolved = inspect_browser_tab_url(
                'https://example.com/',
                {'https://app.example'},
            )
        self.assertEqual(mode, 'direct')
        self.assertEqual(resolved, 'https://example.com/')

        blocked_response = Mock(status_code=403, headers={})
        blocked_response.close = Mock()
        with (
            patch(
                'workspace.views.socket.getaddrinfo',
                return_value=[(2, 1, 6, '', ('93.184.216.34', 443))],
            ),
            patch('workspace.views.requests.get', return_value=blocked_response),
        ):
            mode, _ = inspect_browser_tab_url(
                'https://example.com/',
                {'https://app.example'},
            )
        self.assertEqual(mode, 'unsupported')

    def test_inspection_offloads_spotify_mdn_and_reddit_auth_routes(self):
        with patch(
            'workspace.views.socket.getaddrinfo',
            return_value=[(2, 1, 6, '', ('93.184.216.34', 443))],
        ):
            self.assertEqual(
                inspect_browser_tab_url(
                    'https://open.spotify.com/',
                    {'https://app.example'},
                )[0],
                'unsupported',
            )
            self.assertEqual(
                inspect_browser_tab_url(
                    'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
                    {'https://app.example'},
                )[0],
                'unsupported',
            )
            self.assertEqual(
                inspect_browser_tab_url(
                    'https://www.reddit.com/r/python/',
                    {'https://app.example'},
                )[0],
                'proxy',
            )
            self.assertEqual(
                inspect_browser_tab_url(
                    'https://www.reddit.com/login/',
                    {'https://app.example'},
                )[0],
                'unsupported',
            )
            for route in ('register', 'submit', 'settings', 'prefs', 'chat'):
                self.assertTrue(
                    is_reddit_auth_route(f'https://www.reddit.com/{route}/')
                )

    def test_inspection_endpoint_returns_direct_embed_decision_as_json(self):
        request = APIRequestFactory().get(
            '/api/workspace/board/browsertabs/proxy/',
            {
                'url': 'https://example.com/',
                'token': 'test-token',
                'tabId': 'tab-id',
                'inspect': '1',
            },
        )
        with (
            override_settings(ALLOWED_HOSTS=['testserver']),
            patch('workspace.views.AccessToken'),
            patch(
                'workspace.views.inspect_browser_tab_url',
                return_value=('direct', 'https://example.com/final'),
            ),
        ):
            response = BrowserTabProxyView.as_view()(request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {
                'type': 'BROWSER_TAB_DIRECT_EMBED',
                'url': 'https://example.com/final',
            },
        )

    def test_inspector_offloads_empty_shell_after_body_inspection(self):
        shell_response = Mock(
            status_code=200,
            headers={
                'X-Frame-Options': 'SAMEORIGIN',
                'Content-Type': 'text/html; charset=utf-8',
            },
            encoding='utf-8',
            iter_content=Mock(return_value=[b'<div id="root"></div>']),
        )
        shell_response.close = Mock()
        with (
            patch(
                'workspace.views.socket.getaddrinfo',
                return_value=[(2, 1, 6, '', ('93.184.216.34', 443))],
            ),
            patch('workspace.views.requests.get', return_value=shell_response),
        ):
            mode, _ = inspect_browser_tab_url(
                'https://example.com/',
                {'https://app.example'},
                verify_shell=True,
            )
        self.assertEqual(mode, 'unsupported')

    def test_empty_client_rendered_shells_are_detected(self):
        self.assertTrue(is_empty_spa_shell('<div id="root"></div>'))
        self.assertTrue(is_empty_spa_shell('<shreddit-app></shreddit-app>'))
        self.assertTrue(
            is_empty_spa_shell(
                '<html><body><script type="module">start()</script>'
                '<svg><text>Ignored SVG text</text></svg></body></html>'
            )
        )
        self.assertTrue(
            is_empty_spa_shell(
                '<html><body><script id="__NEXT_DATA__">{}</script>'
                '<noscript>Enable JavaScript</noscript></body></html>'
            )
        )
        self.assertFalse(
            is_empty_spa_shell(
                '<div id="root">' + ('Server-rendered article text. ' * 10) + '</div>'
            )
        )
        self.assertFalse(is_empty_spa_shell('<main>Wikipedia article content</main>'))

    def test_reddit_urls_use_json_and_render_posts(self):
        with patch(
            'workspace.views.socket.getaddrinfo',
            return_value=[(2, 1, 6, '', ('151.101.1.140', 443))],
        ):
            self.assertEqual(
                reddit_json_url('https://www.reddit.com/r/python/'),
                'https://old.reddit.com/r/python.json',
            )
            self.assertEqual(
                reddit_json_url('https://reddit.com/search/?q=python'),
                'https://old.reddit.com/search.json?q=python',
            )

        rendered = render_reddit_html(
            [{
                'data': {
                    'children': [{
                        'kind': 't3',
                        'data': {
                            'title': '<unsafe title>',
                            'subreddit': 'python',
                            'author': 'example-user',
                            'score': 10,
                            'selftext': 'Post body',
                            'permalink': '/r/python/comments/abc/example/',
                            'url': 'https://example.com/article',
                        },
                    }],
                },
            }, {
                'data': {
                    'children': [{
                        'kind': 't1',
                        'data': {
                            'body': 'A helpful comment',
                            'permalink': '/r/python/comments/abc/example/comment/',
                            'author': 'commenter',
                            'score': 2,
                        },
                    }],
                },
            }],
            'https://old.reddit.com/r/python.json',
        )

        self.assertIn('&lt;unsafe title&gt;', rendered)
        self.assertIn('https://www.reddit.com/r/python/comments/abc/example/', rendered)
        self.assertIn('https://example.com/article', rendered)
        self.assertIn('A helpful comment', rendered)
        self.assertIn(
            'https://www.reddit.com/r/python/comments/abc/example/comment/',
            rendered,
        )

    def test_reddit_rss_url_maps_routes_and_preserves_search_options(self):
        with patch(
            'workspace.views.socket.getaddrinfo',
            return_value=[(2, 1, 6, '', ('151.101.1.140', 443))],
        ):
            expected_routes = {
                'https://reddit.com/': 'https://www.reddit.com/.rss',
                'https://reddit.com/hot': 'https://www.reddit.com/hot/.rss',
                'https://reddit.com/new/': 'https://www.reddit.com/new/.rss',
                'https://reddit.com/top': 'https://www.reddit.com/top/.rss',
                'https://reddit.com/rising': 'https://www.reddit.com/rising/.rss',
                'https://reddit.com/r/python/': 'https://www.reddit.com/r/python/.rss',
                (
                    'https://reddit.com/r/python/comments/abc123/'
                    'a-post-title?context=3'
                ): (
                    'https://www.reddit.com/r/python/comments/abc123/.rss'
                ),
                'https://reddit.com/search/?q=python&sort=top&t=month&x=ignored': (
                    'https://www.reddit.com/search.rss?q=python&sort=top&t=month'
                ),
            }
            for source, expected in expected_routes.items():
                with self.subTest(source=source):
                    self.assertEqual(reddit_rss_url(source), expected)

    def test_reddit_json_login_redirect_falls_back_to_sanitized_rss_html(self):
        rss_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <title>Helpful &amp; safe post</title>
            <link href="https://www.reddit.com/r/python/comments/abc/post/"/>
            <author><name>example-user</name></author>
            <updated>2026-12-31T00:00:00Z</updated>
            <content type="html"><![CDATA[
              <p>Useful <strong>content</strong> <a href="https://example.com/">link</a></p>
              <script>alert(1)</script><iframe src="https://bad.example"></iframe>
            ]]></content>
          </entry>
        </feed>"""
        request = APIRequestFactory().get(
            '/api/workspace/board/browsertabs/proxy/',
            {
                'url': 'https://www.reddit.com/r/python/',
                'token': 'test-token',
                'tabId': 'reddit-tab',
            },
        )
        json_login_response = Mock(
            status_code=302,
            headers={
                'Location': (
                    'https://old.reddit.com/login/?dest='
                    'https%3A%2F%2Fold.reddit.com%2Fr%2Fpython.json'
                ),
            },
        )
        json_login_response.close = Mock()
        rss_response = Mock(
            status_code=200,
            headers={'Content-Type': 'application/atom+xml'},
            iter_content=Mock(return_value=[rss_xml]),
        )
        rss_response.close = Mock()
        with (
            override_settings(ALLOWED_HOSTS=['testserver']),
            patch(
                'workspace.views.socket.getaddrinfo',
                return_value=[(2, 1, 6, '', ('151.101.1.140', 443))],
            ),
            patch('workspace.views.AccessToken'),
            patch(
                'workspace.views.requests.get',
                side_effect=[json_login_response, rss_response],
            ) as upstream_get,
        ):
            response = BrowserTabProxyView.as_view()(request)

        self.assertEqual(response.status_code, 200)
        rendered = response.content.decode()
        self.assertIn('Helpful &amp; safe post', rendered)
        self.assertIn('Useful <strong>content</strong>', rendered)
        self.assertIn('example-user', rendered)
        self.assertIn('2026-12-31T00:00:00Z', rendered)
        self.assertIn('https://example.com/', rendered)
        self.assertNotIn('alert(1)', rendered)
        self.assertNotIn('iframe', rendered.lower())
        self.assertIn('BROWSER_TAB_READY', rendered)
        self.assertEqual(upstream_get.call_count, 2)
        self.assertNotIn('headers', upstream_get.call_args_list[0].kwargs)
        self.assertNotIn('headers', upstream_get.call_args_list[1].kwargs)

    def test_reddit_login_redirect_is_reported_for_offloading(self):
        response = Mock(status_code=302)
        response.headers = {
            'Location': (
                'https://old.reddit.com/login/?dest='
                'https%3A%2F%2Fold.reddit.com%2Fr%2Fpython.json'
            ),
        }
        response.close = Mock()
        with (
            patch(
                'workspace.views.socket.getaddrinfo',
                return_value=[(2, 1, 6, '', ('151.101.1.140', 443))],
            ),
            patch('workspace.views.requests.get', return_value=response) as get,
        ):
            status_code, _, payload = fetch_reddit_json(
                'https://www.reddit.com/r/python/'
            )

        self.assertEqual(status_code, 401)
        self.assertIsNone(payload)
        get.assert_called_once()
        self.assertNotIn('headers', get.call_args.kwargs)

    def test_unsupported_site_response_posts_to_parent(self):
        response = browser_tab_message_response(
            'BROWSER_TAB_UNSUPPORTED',
            'tab-id',
            'https://example.com/',
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn('BROWSER_TAB_UNSUPPORTED', response.content.decode())
        self.assertIn('https://example.com/', response.content.decode())


class BrowserTabsViewTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='example-user',
            password='test-password',
        )
        self.team = Team.objects.create(
            name='Example Team',
            created_by=self.user,
        )
        UserProfile.objects.create(
            user=self.user,
            name='Example User',
            mail='user@example.com',
            role=UserProfile.Role.LEAD,
            team=self.team,
        )
        self.board = Board.objects.create(
            team=self.team,
            board_type=Board.boardTypeChoices.team,
            name='Example Board',
        )
        self.galaxy = Galaxy.objects.create(
            board=self.board,
            name='Example Galaxy',
            x_position=0,
            y_position=0,
            width=100,
            height=100,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def make_tab(self, **overrides):
        data = {
            'board': str(self.board.id),
            'title': 'Example tab',
            'x_position': 10,
            'y_position': 20,
        }
        data.update(overrides)
        return self.client.post(
            reverse('browser-tabs-create'),
            data,
            format='json',
        )

    def test_create_places_tab_on_board_when_galaxy_and_url_are_omitted(self):
        response = self.make_tab()

        self.assertEqual(response.status_code, 201)
        browser_tab = BrowserTabs.objects.get(id=response.data['data']['id'])
        self.assertEqual(browser_tab.board, self.board)
        self.assertIsNone(browser_tab.galaxy)
        self.assertIsNone(browser_tab.url)
        self.assertEqual(browser_tab.created_by, self.user)
        self.assertEqual(browser_tab.default_width, browser_tab.width)
        self.assertEqual(browser_tab.default_height, browser_tab.height)

        initial_size = (browser_tab.default_width, browser_tab.default_height)
        patch_response = self.client.patch(
            reverse('browser-tabs-detail', args=[browser_tab.id]),
            {'width': 440, 'height': 440},
            format='json',
        )

        self.assertEqual(patch_response.status_code, 200)
        browser_tab.refresh_from_db()
        self.assertEqual(
            (browser_tab.default_width, browser_tab.default_height),
            initial_size,
        )

    def test_patch_can_move_tab_into_a_galaxy_and_update_its_url(self):
        browser_tab = BrowserTabs.objects.create(
            board=self.board,
            title='Example tab',
            x_position=10,
            y_position=20,
            created_by=self.user,
        )

        with (
            patch(
                'workspace.views.fetch_link_metadata',
                return_value={
                    'url': 'https://example.com/',
                    'title': 'Example Domain',
                    'description': 'Example description',
                    'preview_image': 'https://example.com/image.png',
                    'favicon_url': 'https://example.com/favicon.ico',
                },
            ),
        ):
            response = self.client.patch(
                reverse('browser-tabs-detail', args=[browser_tab.id]),
                {
                    'galaxy': str(self.galaxy.id),
                    'url': 'https://example.com/',
                    'x_position': 30,
                    'y_position': 40,
                    'width': 500,
                    'height': 400,
                },
                format='json',
            )

        self.assertEqual(response.status_code, 200)
        browser_tab.refresh_from_db()
        self.assertEqual(browser_tab.galaxy, self.galaxy)
        self.assertEqual(browser_tab.url, 'https://example.com/')
        self.assertEqual(browser_tab.x_position, 30)
        self.assertEqual(browser_tab.y_position, 40)
        self.assertEqual(browser_tab.width, 500)
        self.assertEqual(browser_tab.height, 400)
        self.assertEqual(browser_tab.title, 'Example Domain')
        self.assertEqual(browser_tab.description, 'Example description')
        self.assertEqual(browser_tab.preview_image, 'https://example.com/image.png')

    def test_metadata_uses_social_tags_and_resolves_relative_images(self):
        html = """
            <html><head>
              <title>Fallback title</title>
              <meta property="og:title" content="Social title">
              <meta name="twitter:description" content="Social description">
              <meta property="og:image" content="/images/preview.png">
              <link rel="icon" href="/favicon.svg">
            </head></html>
        """

        with patch(
            'workspace.link_metadata._fetch_html',
            return_value=(html, 'https://example.com/page'),
        ):
            metadata = fetch_link_metadata('https://example.com/page')

        self.assertEqual(metadata['title'], 'Social title')
        self.assertEqual(metadata['description'], 'Social description')
        self.assertEqual(
            metadata['preview_image'],
            'https://example.com/images/preview.png',
        )
        self.assertEqual(metadata['favicon_url'], 'https://example.com/favicon.svg')

    def test_public_page_fetch_is_bounded_and_parses_html(self):
        response = Mock(status=200)
        response.getheader.side_effect = lambda name, default='': {
            'Content-Type': 'text/html; charset=utf-8',
        }.get(name, default)
        response.headers.get_content_charset.return_value = 'utf-8'
        response.read.return_value = (
            b'<html><head><title>Fetched title</title></head></html>'
        )
        connection = Mock(sock=None)
        connection.getresponse.return_value = response

        with (
            patch(
                'workspace.link_metadata.socket.getaddrinfo',
                return_value=[
                    (2, 1, 6, '', ('93.184.216.34', 80)),
                ],
            ),
            patch(
                'workspace.link_metadata._PinnedHTTPConnection',
                return_value=connection,
            ),
        ):
            metadata = fetch_link_metadata('http://public.example/')

        self.assertEqual(metadata['title'], 'Fetched title')
        self.assertEqual(metadata['url'], 'http://public.example/')
        response.read.assert_called_once_with(64 * 1024)
        connection.request.assert_called_once()

    def test_private_addresses_are_rejected_before_fetching(self):
        with self.assertRaises(UnsafeLinkError):
            fetch_link_metadata('http://127.0.0.1/')

    def test_nonstandard_ports_are_rejected_before_fetching(self):
        with self.assertRaises(UnsafeLinkError):
            fetch_link_metadata('https://example.com:8443/')

    def test_redirect_to_private_address_is_blocked_before_second_request(self):
        response = Mock(status=302)
        response.getheader.return_value = 'http://127.0.0.1/internal'
        connection = Mock(sock=None)
        connection.getresponse.return_value = response

        def resolve_address(hostname, port, **kwargs):
            address = '127.0.0.1' if hostname == '127.0.0.1' else '93.184.216.34'
            return [(2, kwargs['type'], 6, '', (address, port))]

        with (
            patch(
                'workspace.link_metadata.socket.getaddrinfo',
                side_effect=resolve_address,
            ),
            patch(
                'workspace.link_metadata._PinnedHTTPConnection',
                return_value=connection,
            ) as connect,
        ):
            with self.assertRaises(MetadataFetchError):
                fetch_link_metadata('http://public.example/')

        connect.assert_called_once()

    def test_create_rejects_a_private_preview_url(self):
        response = self.make_tab(url='http://127.0.0.1/')

        self.assertEqual(response.status_code, 400)
        self.assertIn('url', response.data['errors'])

    @patch(
        'workspace.views.fetch_link_metadata',
        side_effect=MetadataFetchError('Website unavailable'),
    )
    def test_metadata_failure_keeps_tab_and_uses_domain_fallback(
        self,
        fetch_metadata,
    ):
        response = self.make_tab(
            url='https://preview.example/',
        )

        self.assertEqual(response.status_code, 201)
        browser_tab = BrowserTabs.objects.get(id=response.data['data']['id'])
        self.assertEqual(browser_tab.title, 'preview.example')
        self.assertEqual(
            browser_tab.favicon_url,
            'https://www.google.com/s2/favicons?domain=preview.example&sz=64',
        )
        self.assertEqual(browser_tab.url, 'https://preview.example/')
        fetch_metadata.assert_called_once_with('https://preview.example/')

    def test_board_get_separates_board_tabs_from_galaxy_tabs(self):
        board_tab = BrowserTabs.objects.create(
            board=self.board,
            title='Board tab',
            x_position=10,
            y_position=20,
            created_by=self.user,
        )
        galaxy_tab = BrowserTabs.objects.create(
            board=self.board,
            galaxy=self.galaxy,
            title='Galaxy tab',
            x_position=30,
            y_position=40,
            created_by=self.user,
        )

        response = self.client.get(
            reverse('board-view', args=[self.board.id]),
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [tab['id'] for tab in response.data['browsertabs']],
            [str(board_tab.id)],
        )
        self.assertEqual(
            [
                tab['id']
                for tab in response.data['galaxies'][0]['browsertabs']
            ],
            [str(galaxy_tab.id)],
        )

    def test_create_rejects_a_galaxy_from_a_different_board(self):
        other_board = Board.objects.create(
            team=self.team,
            name='Other Board',
        )
        other_galaxy = Galaxy.objects.create(
            board=other_board,
            name='Other Galaxy',
            x_position=0,
            y_position=0,
            width=100,
            height=100,
        )

        response = self.make_tab(galaxy=str(other_galaxy.id))

        self.assertEqual(response.status_code, 400)
        self.assertIn('galaxy', response.data['errors'])

    def test_delete_removes_tab(self):
        browser_tab = BrowserTabs.objects.create(
            board=self.board,
            title='Example tab',
            x_position=10,
            y_position=20,
            created_by=self.user,
        )

        response = self.client.delete(
            reverse('browser-tabs-detail', args=[browser_tab.id]),
        )

        self.assertEqual(response.status_code, 204)
        self.assertFalse(BrowserTabs.objects.filter(id=browser_tab.id).exists())
