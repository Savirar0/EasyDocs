import secrets
import uuid

from django.contrib.auth.models import User
from django.core.validators import RegexValidator
from django.db import models


def generate_team_code():
    return secrets.token_hex(8).upper()


class Team(models.Model):
    domain_validator = RegexValidator(
        regex=r'^[a-zA-Z0-9][a-zA-Z0-9-]{0,61}[a-zA-Z0-9](?:\.[a-zA-Z]{2,})+$',
        message="Enter a domain like 'company.com', without http:// or https://.",
    )
    name = models.CharField(max_length=117, help_text="Please enter your company name.")
    domain = models.CharField(
        max_length=256,
        unique=True,
        null=True,
        blank=True,
        validators=[domain_validator],
    )
    code = models.CharField(max_length=16, unique=True, default=generate_team_code)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_teams",
    )


class UserProfile(models.Model):
    class Role(models.TextChoices):
        LEAD = "LEAD", "Lead"
        MEMBER = "MEMBER", "Member"

    name = models.CharField(max_length=30)
    mail = models.EmailField(max_length=50, unique=True)
    empId = models.CharField(max_length=10, unique=True, null=True, blank=True)
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.MEMBER,
    )
    team = models.ForeignKey(
        Team,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="members",
    )


class TeamJoinRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        ACCEPTED = "ACCEPTED", "Accepted"
        DECLINED = "DECLINED", "Declined"

    team = models.ForeignKey(
        Team,
        on_delete=models.CASCADE,
        related_name="join_requests",
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="team_join_requests",
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["team", "user"],
                condition=models.Q(status="PENDING"),
                name="one_pending_team_join_request",
            )
        ]
