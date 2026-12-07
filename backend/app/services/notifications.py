from __future__ import annotations


class NotificationService:
    @staticmethod
    async def notify_workspace(
        workspace_id: str,
        event: str,
        payload: dict,
    ) -> None:
        pass  # Implement WebSocket notification

    @staticmethod
    async def notify_user(
        user_id: str,
        event: str,
        payload: dict,
    ) -> None:
        pass  # Implement user notification
