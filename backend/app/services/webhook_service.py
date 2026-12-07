from __future__ import annotations

import httpx


class WebhookService:
    @staticmethod
    async def dispatch(webhook_url: str, event: str, payload: dict) -> bool:
        body = {
            "event": event,
            "payload": payload,
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(webhook_url, json=body)
                return resp.is_success
        except Exception:
            return False
