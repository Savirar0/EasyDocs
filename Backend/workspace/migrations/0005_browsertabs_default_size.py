from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspace', '0004_browsertabs_description_browsertabs_favicon_url_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='browsertabs',
            name='default_width',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=8, null=True),
        ),
        migrations.AddField(
            model_name='browsertabs',
            name='default_height',
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=8, null=True),
        ),
    ]
