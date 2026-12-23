import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


def create_personal_and_team_boards(apps, schema_editor):
    Board = apps.get_model("workspace", "Board")
    Galaxy = apps.get_model("workspace", "Galaxy")
    Team = apps.get_model("accounts", "Team")
    UserProfile = apps.get_model("accounts", "UserProfile")

    for team in Team.objects.all():
        primary_boards = list(
            Board.objects.filter(team_id=team.pk, board_type="PRIMARY").order_by("pk")
        )
        if primary_boards:
            primary_boards[0].board_type = "TEAM"
            primary_boards[0].name = "Team Board"
            primary_boards[0].save(update_fields=["board_type", "name"])
            for extra_board in primary_boards[1:]:
                extra_board.board_type = "CUSTOM"
                extra_board.save(update_fields=["board_type"])
        else:
            Board.objects.create(team_id=team.pk, board_type="TEAM", name="Team Board")

    for profile in UserProfile.objects.select_related("user"):
        board = Board.objects.create(
            owner_id=profile.user_id,
            board_type="PRIMARY",
            name="Personal Board",
        )
        Galaxy.objects.create(
            board_id=board.pk,
            name="Primary Galaxy",
            x_position=100,
            y_position=100,
            width=500,
            height=500,
        )


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0009_team_accounts"),
        ("workspace", "0006_remove_browsertabs_description_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RenameField(model_name="board", old_name="company", new_name="team"),
        migrations.AddField(
            model_name="board",
            name="owner",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="boards",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AlterField(
            model_name="board",
            name="team",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="boards",
                to="accounts.team",
            ),
        ),
        migrations.AlterField(
            model_name="board",
            name="board_type",
            field=models.CharField(
                choices=[("PRIMARY", "Primary"), ("TEAM", "Team"), ("CLIENT", "Client"), ("CUSTOM", "Custom")],
                default="PRIMARY",
                max_length=20,
            ),
        ),
        migrations.RunPython(create_personal_and_team_boards, migrations.RunPython.noop),
        migrations.RunSQL('SET CONSTRAINTS ALL IMMEDIATE;', reverse_sql=migrations.RunSQL.noop),
        migrations.AddConstraint(
            model_name="board",
            constraint=models.CheckConstraint(
                condition=(
                    models.Q(owner__isnull=False, team__isnull=True)
                    | models.Q(owner__isnull=True, team__isnull=False)
                ),
                name="board_has_one_owner",
            ),
        ),
        migrations.AddConstraint(
            model_name="board",
            constraint=models.UniqueConstraint(
                condition=models.Q(board_type="PRIMARY"),
                fields=("owner",),
                name="one_primary_board_per_user",
            ),
        ),
        migrations.AddConstraint(
            model_name="board",
            constraint=models.UniqueConstraint(
                condition=models.Q(board_type="TEAM"),
                fields=("team",),
                name="one_team_board_per_team",
            ),
        ),
    ]
