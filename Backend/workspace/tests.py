from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from accounts.models import Company, UserProfile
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

    def test_patch_can_move_tab_into_a_galaxy_and_update_its_url(self):
        browser_tab = BrowserTabs.objects.create(
            board=self.board,
            title='Example tab',
            x_position=10,
            y_position=20,
            created_by=self.user,
        )

        response = self.client.patch(
            reverse('browser-tabs-detail', args=[browser_tab.id]),
            {
                'galaxy': str(self.galaxy.id),
                'url': 'https://example.com/',
                'x_position': 30,
            },
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        browser_tab.refresh_from_db()
        self.assertEqual(browser_tab.galaxy, self.galaxy)
        self.assertEqual(browser_tab.url, 'https://example.com/')
        self.assertEqual(browser_tab.x_position, 30)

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
