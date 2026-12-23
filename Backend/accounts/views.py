from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import Team, TeamJoinRequest, UserProfile
from .serializers import MyTokenObtainPairSerializer
from workspace.models import Board, Galaxy


class MyTokenObtainPairView(TokenObtainPairView):
    serializer_class = MyTokenObtainPairSerializer


@api_view(["POST"])
@permission_classes([AllowAny])
def register(request):
    data = request.data
    name = str(data.get("name", "")).strip()
    mail = str(data.get("email", "")).strip().lower()
    username = str(data.get("username", "")).strip()
    password = data.get("password", "")

    if not all([name, mail, username, password]):
        return Response(
            {"error": "Name, email, username, and password are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if User.objects.filter(username=username).exists():
        return Response({"error": "Username is already taken."}, status=status.HTTP_400_BAD_REQUEST)
    if UserProfile.objects.filter(mail=mail).exists():
        return Response({"error": "An account with this email already exists."}, status=status.HTTP_400_BAD_REQUEST)

    try:
        with transaction.atomic():
            user = User(username=username, email=mail)
            user.set_password(password)
            user.full_clean()
            validate_password(password, user)
            user.save()
            profile = UserProfile(
                user=user,
                name=name,
                mail=mail,
                role=UserProfile.Role.MEMBER,
            )
            profile.full_clean()
            profile.save()
            board = Board.objects.create(
                owner=user,
                board_type=Board.boardTypeChoices.primary,
                name="Personal Board",
            )
            Galaxy.objects.create(
                board=board,
                name="Primary Galaxy",
                x_position=100,
                y_position=100,
                width=500,
                height=500,
            )
    except IntegrityError:
        return Response(
            {"error": "An account with those details already exists."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    except ValidationError as error:
        return Response({"error": error.messages[0]}, status=status.HTTP_400_BAD_REQUEST)

    return Response({"message": "Account created successfully."}, status=status.HTTP_201_CREATED)


def team_details(team, include_code=False):
    details = {
        "id": team.id,
        "name": team.name,
        "domain": team.domain,
        "lead_id": team.created_by_id,
    }
    if include_code:
        details["code"] = team.code
    return details


class TeamView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = request.user.userprofile
        if not profile.team:
            return Response({"team": None}, status=status.HTTP_200_OK)

        team = profile.team
        is_lead = team.created_by_id == request.user.id
        result = team_details(team, include_code=is_lead)
        result["role"] = "LEAD" if is_lead else "MEMBER"
        result["members"] = [
            {"id": member.user_id, "name": member.name, "username": member.user.username}
            for member in team.members.select_related("user").order_by("name")
        ]
        result["requests"] = []
        if is_lead:
            result["requests"] = [
                {
                    "id": join_request.id,
                    "name": join_request.user.userprofile.name,
                    "username": join_request.user.username,
                }
                for join_request in team.join_requests.filter(
                    status=TeamJoinRequest.Status.PENDING
                ).select_related("user", "user__userprofile")
            ]
        return Response({"team": result}, status=status.HTTP_200_OK)

    def post(self, request):
        profile = request.user.userprofile
        if profile.team_id:
            return Response({"error": "Leave your current team before creating one."}, status=status.HTTP_400_BAD_REQUEST)

        name = str(request.data.get("name", "")).strip()
        domain = str(request.data.get("domain", "")).strip().lower() or None
        if not name:
            return Response({"error": "Team name is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            with transaction.atomic():
                team = Team(name=name, domain=domain, created_by=request.user)
                team.full_clean()
                team.save()
                profile.team = team
                profile.role = UserProfile.Role.LEAD
                profile.save(update_fields=["team", "role"])
                Board.objects.create(
                    team=team,
                    board_type=Board.boardTypeChoices.team,
                    name="Team Board",
                )
        except IntegrityError:
            return Response(
                {"error": "That team domain is already in use."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except ValidationError as error:
            return Response({"error": error.messages[0]}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {"team": team_details(team, include_code=True)},
            status=status.HTTP_201_CREATED,
        )


class TeamJoinView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        profile = request.user.userprofile
        code = str(request.data.get("code", "")).strip().upper()
        if profile.team_id:
            return Response({"error": "You are already on a team."}, status=status.HTTP_400_BAD_REQUEST)

        team = get_object_or_404(Team, code=code)
        if team.created_by_id == request.user.id:
            return Response({"error": "You already lead this team."}, status=status.HTTP_400_BAD_REQUEST)
        join_request, created = TeamJoinRequest.objects.get_or_create(
            team=team,
            user=request.user,
            status=TeamJoinRequest.Status.PENDING,
        )
        if not created:
            return Response({"message": "Your request is already pending."}, status=status.HTTP_200_OK)
        return Response({"message": "Join request sent."}, status=status.HTTP_201_CREATED)


class TeamJoinRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, request_id):
        join_request = get_object_or_404(
            TeamJoinRequest.objects.select_related("team", "user"),
            id=request_id,
            team__created_by=request.user,
            status=TeamJoinRequest.Status.PENDING,
        )
        decision = request.data.get("decision")
        if decision not in {"ACCEPTED", "DECLINED"}:
            return Response({"error": "Decision must be ACCEPTED or DECLINED."}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            join_request.status = decision
            join_request.save(update_fields=["status"])
            if decision == TeamJoinRequest.Status.ACCEPTED:
                member = join_request.user.userprofile
                if member.team_id:
                    join_request.status = TeamJoinRequest.Status.DECLINED
                    join_request.save(update_fields=["status"])
                    return Response(
                        {"error": "This user has already joined another team."},
                        status=status.HTTP_409_CONFLICT,
                    )
                member.team = join_request.team
                member.role = UserProfile.Role.MEMBER
                member.save(update_fields=["team", "role"])
        return Response({"message": f"Request {decision.lower()}."}, status=status.HTTP_200_OK)


class TeamMemberView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, user_id):
        profile = request.user.userprofile
        if not profile.team_id or profile.team.created_by_id != request.user.id:
            return Response({"error": "Only the team lead can remove members."}, status=status.HTTP_403_FORBIDDEN)
        member = get_object_or_404(
            UserProfile,
            team=profile.team,
            user_id=user_id,
        )
        if member.user_id == request.user.id:
            return Response({"error": "The team lead cannot remove themself."}, status=status.HTTP_400_BAD_REQUEST)
        member.team = None
        member.role = UserProfile.Role.MEMBER
        member.save(update_fields=["team", "role"])
        return Response(status=status.HTTP_204_NO_CONTENT)
