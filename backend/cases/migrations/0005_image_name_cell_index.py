from pathlib import Path

from django.db import migrations, models


def backfill(apps, schema_editor):
    """Ảnh cũ: tên = tên tệp đang lưu. Nhân cũ: đánh số 1..n theo id trong từng ảnh."""
    FishImage = apps.get_model("cases", "FishImage")
    Cell = apps.get_model("cases", "Cell")
    for image in FishImage.objects.all().iterator():
        if image.original_file:
            image.name = Path(image.original_file.name).name[:255]
            image.save(update_fields=["name"])
        cells = list(Cell.objects.filter(image_id=image.id).order_by("id"))
        for n, cell in enumerate(cells, start=1):
            cell.index = n
        Cell.objects.bulk_update(cells, ["index"])


class Migration(migrations.Migration):

    dependencies = [
        ("cases", "0004_case_status_pending_completed"),
    ]

    operations = [
        migrations.AddField(
            model_name="fishimage",
            name="name",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="cell",
            name="index",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
