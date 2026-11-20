from .models import AuditLog


def log(user, action: str):
    AuditLog.objects.create(
        user=user if getattr(user, "is_authenticated", False) else None,
        action=action[:255],
    )
