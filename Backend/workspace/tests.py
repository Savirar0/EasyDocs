from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient
from unittest.mock import Mock, patch

from accounts.models import Company, UserProfile
from .link_metadata import (
    MetadataFetchError,
    UnsafeLinkError,
    fetch_link_metadata,
)
from .models import Board, BrowserTabs, Galaxy


class BrowserTabsViewTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(
            name='Example Company',
            username='example-company',
            mail='company@example.com',
            phone_number='+12345678901',
            location='Example City',
        )
        self.user = User.objects.create_user(
            username='example-user',
            password='test-password',
        )
        UserProfile.objects.create(
            user=self.user,
            name='Example User',
            mail='user@example.com',
            role=UserProfile.role_choices.mng,
            company=self.company,
        )
        self.board = Board.objects.create(
            company=self.company,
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
            company=self.company,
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
