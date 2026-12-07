from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app


@pytest.mark.asyncio
async def test_health():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "healthy"


@pytest.mark.asyncio
async def test_register_and_login():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        register_resp = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "newuser@test.com",
                "username": "newusertest",
                "password": "Test1234!",
                "display_name": "New User",
            },
        )
        assert register_resp.status_code == 201
        assert "id" in register_resp.json()

        login_resp = await client.post(
            "/api/v1/auth/login",
            json={"email": "newuser@test.com", "password": "Test1234!"},
        )
        assert login_resp.status_code == 200
        data = login_resp.json()
        assert "access_token" in data
        assert "refresh_token" in data


@pytest.mark.asyncio
async def test_login_invalid_credentials():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/auth/login",
                json={"email": "nonexistent@test.com", "password": "WrongPass123!"},
            )
            assert resp.status_code == 401


@pytest.fixture
def sent_emails(monkeypatch):
    """Capture (kind, email, token) instead of sending real email."""
    from app.services.email_service import EmailService

    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr(
        EmailService,
        "send_verification_email",
        staticmethod(lambda email, token: sent.append(("verify", email, token)) or True),
    )
    monkeypatch.setattr(
        EmailService,
        "send_password_reset_email",
        staticmethod(lambda email, token: sent.append(("reset", email, token)) or True),
    )
    return sent


@pytest.mark.asyncio
async def test_register_sends_usable_verification_token(sent_emails):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/auth/register",
            json={
                "email": "verifyme@test.com",
                "username": "verifyme",
                "password": "Test1234!",
                "display_name": "Verify Me",
            },
        )
        assert resp.status_code == 201
        assert [(k, e) for k, e, _ in sent_emails] == [("verify", "verifyme@test.com")]
        token = sent_emails[0][2]

        verify_resp = await client.get(f"/api/v1/auth/verify/{token}")
        assert verify_resp.status_code == 200

        # A verification token must not work as a reset token.
        bad = await client.post(
            "/api/v1/auth/reset-password",
            json={"token": token, "new_password": "Hijack1234!"},
        )
        assert bad.status_code == 400


@pytest.mark.asyncio
async def test_forgot_password_sends_usable_reset_token(sent_emails, test_user):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/auth/forgot-password", json={"email": test_user.email}
        )
        assert resp.status_code == 200
        assert [(k, e) for k, e, _ in sent_emails] == [("reset", test_user.email)]
        token = sent_emails[0][2]

        reset_resp = await client.post(
            "/api/v1/auth/reset-password",
            json={"token": token, "new_password": "NewPass1234!"},
        )
        assert reset_resp.status_code == 200

        login_resp = await client.post(
            "/api/v1/auth/login",
            json={"email": test_user.email, "password": "NewPass1234!"},
        )
        assert login_resp.status_code == 200


@pytest.mark.asyncio
async def test_forgot_password_unknown_email_sends_nothing(sent_emails):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/auth/forgot-password", json={"email": "nobody@test.com"}
        )
        assert resp.status_code == 200
        assert sent_emails == []


def test_email_links_point_at_frontend_routes(monkeypatch):
    from app.core.config import settings
    from app.services.email_service import EmailService

    monkeypatch.setattr(settings, "FRONTEND_URL", "https://app.example.com/")
    sent: list[dict] = []
    monkeypatch.setattr(
        EmailService, "send_email", staticmethod(lambda **kw: sent.append(kw) or True)
    )

    EmailService.send_verification_email("a@test.com", "tok.verify")
    EmailService.send_password_reset_email("a@test.com", "tok.reset")

    assert "https://app.example.com/verify/tok.verify" in sent[0]["body"]
    assert 'href="https://app.example.com/verify/tok.verify"' in sent[0]["html"]
    assert "https://app.example.com/reset-password/tok.reset" in sent[1]["body"]
    assert 'href="https://app.example.com/reset-password/tok.reset"' in sent[1]["html"]
