from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from .models import Team, TeamJoinRequest, UserProfile
from workspace.models import Board, Galaxy


class AccountAndTeamTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def register(self, username, email):
        return self.client.post(
            reverse("register"),
            {
                "name": username.title(),
                "email": email,
                "username": username,
                "password": "test-password",
            },
            format="json",
        )

    def test_registration_creates_a_personal_board_without_a_team(self):
        response = self.register("personal-user", "personal@example.com")

        self.assertEqual(response.status_code, 201, response.data)
        user = User.objects.get(username="personal-user")
        profile = user.userprofile
        board = Board.objects.get(owner=user)
        self.assertIsNone(profile.team)
        self.assertEqual(board.board_type, Board.boardTypeChoices.primary)
        self.assertEqual(board.name, "Personal Board")
        self.assertEqual(Galaxy.objects.filter(board=board).count(), 1)

    def test_team_join_requires_lead_approval_and_removal_keeps_personal_board(self):
        lead_response = self.register("team-lead", "lead@example.com")
        self.assertEqual(lead_response.status_code, 201, lead_response.data)
        lead = User.objects.get(username="team-lead")
        self.client.force_authenticate(user=lead)
        create_response = self.client.post(
            reverse("team"),
            {"name": "Example Team", "domain": ""},
            format="json",
        )
        self.assertEqual(create_response.status_code, 201)
        team = Team.objects.get(name="Example Team")
        team_board = Board.objects.get(team=team, board_type=Board.boardTypeChoices.team)
        self.assertEqual(team.created_by, lead)

        self.assertEqual(self.register("new-member", "member@example.com").status_code, 201)
        member = User.objects.get(username="new-member")
        personal_board = Board.objects.get(owner=member)
        self.client.force_authenticate(user=member)
        join_response = self.client.post(
            reverse("team-join"),
            {"code": team.code},
            format="json",
        )
        self.assertEqual(join_response.status_code, 201)
        self.assertIsNone(member.userprofile.team)
        self.assertEqual(
            self.client.get(reverse("board-view", args=[team_board.id])).status_code,
            404,
        )

        join_request = TeamJoinRequest.objects.get(team=team, user=member)
        self.client.force_authenticate(user=lead)
        lead_team_response = self.client.get(reverse("team"))
        self.assertEqual(lead_team_response.status_code, 200)
        self.assertEqual(lead_team_response.data["team"]["members"][0]["id"], lead.id)
        self.assertEqual(lead_team_response.data["team"]["requests"][0]["id"], join_request.id)
        response = self.client.patch(
            reverse("team-join-request", args=[join_request.id]),
            {"decision": "ACCEPTED"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        member.userprofile.refresh_from_db()
        self.assertEqual(member.userprofile.team, team)
        self.client.force_authenticate(user=member)
        member_team_response = self.client.get(reverse("team"))
        self.assertEqual(member_team_response.status_code, 200)
        self.assertEqual(member_team_response.data["team"]["role"], "MEMBER")
        self.assertNotIn("code", member_team_response.data["team"])

        self.client.force_authenticate(user=member)
        self.assertEqual(
            self.client.get(reverse("board-view", args=[team_board.id])).status_code,
            200,
        )
        self.client.force_authenticate(user=lead)
        remove_response = self.client.delete(
            reverse("team-member", args=[member.id]),
        )
        self.assertEqual(remove_response.status_code, 204)
        member.userprofile.refresh_from_db()
        self.assertIsNone(member.userprofile.team)
        self.assertTrue(Board.objects.filter(pk=personal_board.pk, owner=member).exists())

        self.client.force_authenticate(user=member)
        self.assertEqual(
            self.client.get(reverse("board-view", args=[team_board.id])).status_code,
            404,
        )
        self.assertEqual(self.client.get(reverse("primary-board-view")).status_code, 200)
