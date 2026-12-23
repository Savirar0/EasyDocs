import accounts.models
import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def promote_existing_team_leads(apps, schema_editor):
    Team = apps.get_model("accounts", "Team")
    UserProfile = apps.get_model("accounts", "UserProfile")

    UserProfile.objects.filter(role="MANAGEMENT").update(role="LEAD")
    UserProfile.objects.filter(role="EMPLOYEE").update(role="MEMBER")
    for team in Team.objects.all():
        lead = UserProfile.objects.filter(team_id=team.pk, role="LEAD").order_by("pk").first()
        if not lead:
            lead = UserProfile.objects.filter(team_id=team.pk).order_by("pk").first()
        if lead:
            if lead.role != "LEAD":
                lead.role = "LEAD"
                lead.save(update_fields=["role"])
            UserProfile.objects.filter(team_id=team.pk, role="LEAD").exclude(pk=lead.pk).update(role="MEMBER")
            team.created_by_id = lead.user_id
            team.save(update_fields=["created_by"])


def assign_existing_team_codes(apps, schema_editor):
    Team = apps.get_model("accounts", "Team")
    used_codes = set()
    for team in Team.objects.all():
        code = accounts.models.generate_team_code()
        while code in used_codes:
            code = accounts.models.generate_team_code()
        used_codes.add(code)
        team.code = code
        team.save(update_fields=["code"])


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0008_alter_userprofile_empid"),
        ("workspace", "0006_remove_browsertabs_description_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RenameModel(old_name="Company", new_name="Team"),
        migrations.RenameField(model_name="userprofile", old_name="company", new_name="team"),
        migrations.RemoveField(model_name="team", name="username"),
        migrations.RemoveField(model_name="team", name="mail"),
        migrations.RemoveField(model_name="team", name="phone_number"),
        migrations.RemoveField(model_name="team", name="location"),
        migrations.AlterField(
            model_name="team",
            name="domain",
            field=models.CharField(
                blank=True,
                max_length=256,
                null=True,
                unique=True,
                validators=[
                    django.core.validators.RegexValidator(
                        message="Enter a domain like 'company.com', without http:// or https://.",
                        regex=r"^[a-zA-Z0-9][a-zA-Z0-9-]{0,61}[a-zA-Z0-9](?:\.[a-zA-Z]{2,})+$",
                    )
                ],
            ),
        ),
        migrations.AddField(
            model_name="team",
            name="code",
            field=models.CharField(blank=True, default="", max_length=16),
        ),
        migrations.RunPython(assign_existing_team_codes, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="team",
            name="code",
            field=models.CharField(default=accounts.models.generate_team_code, max_length=16, unique=True),
        ),
        migrations.AddField(
            model_name="team",
            name="created_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="created_teams",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AlterField(
            model_name="userprofile",
            name="team",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="members",
                to="accounts.team",
            ),
        ),
        migrations.AlterField(
            model_name="userprofile",
            name="role",
            field=models.CharField(
                choices=[("LEAD", "Lead"), ("MEMBER", "Member")],
                default="MEMBER",
                max_length=20,
            ),
        ),
        migrations.RunPython(promote_existing_team_leads, migrations.RunPython.noop),
        migrations.CreateModel(
            name="TeamJoinRequest",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                (
                    "status",
                    models.CharField(
                        choices=[("PENDING", "Pending"), ("ACCEPTED", "Accepted"), ("DECLINED", "Declined")],
                        default="PENDING",
                        max_length=10,
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "team",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="join_requests",
                        to="accounts.team",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="team_join_requests",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
        ),
        migrations.AddConstraint(
            model_name="teamjoinrequest",
            constraint=models.UniqueConstraint(
                condition=models.Q(status="PENDING"),
                fields=("team", "user"),
                name="one_pending_team_join_request",
            ),
        ),
    ]
