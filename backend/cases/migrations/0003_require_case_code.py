from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cases", "0002_case_case_code_case_is_locked_and_more"),
    ]

    operations = [
        migrations.AlterField(
            model_name="case",
            name="case_code",
            field=models.CharField(max_length=150, unique=True),
        ),
    ]
