from __future__ import annotations

import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from app.core.config import settings


def _frontend_link(path: str) -> str:
    """Absolute URL into the frontend app, e.g. https://app.example.com/verify/<token>."""
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


class EmailService:
    @staticmethod
    def send_email(to: str, subject: str, body: str, html: str | None = None) -> bool:
        if not settings.EMAIL_ENABLED or not settings.SMTP_HOST:
            return False

        msg = MIMEMultipart("alternative")
        msg["From"] = settings.SMTP_FROM_EMAIL
        msg["To"] = to
        msg["Subject"] = subject

        msg.attach(MIMEText(body, "plain"))
        if html:
            msg.attach(MIMEText(html, "html"))

        try:
            server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT)
            if settings.SMTP_USE_TLS:
                server.starttls()
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(settings.SMTP_FROM_EMAIL, to, msg.as_string())
            server.quit()
            return True
        except Exception:
            return False

    @staticmethod
    def send_notification_email(
        user_email: str,
        notification_type: str,
        title: str,
        body: str,
        data: dict | None = None,
    ) -> bool:
        readable_type = notification_type.replace("_", " ").title()
        html = f"""\
<html><body style="font-family:sans-serif;max-width:600px;margin:0 auto;">
<div style="background:#6366f1;padding:24px;text-align:center;">
<h1 style="color:#fff;margin:0;">{title}</h1>
</div>
<div style="padding:24px;background:#f9fafb;">
<p style="color:#374151;line-height:1.6;">{body}</p>
</div>
<div style="padding:12px;text-align:center;color:#9ca3af;font-size:12px;">
&copy; Graphifai &mdash; {readable_type}
</div>
</body></html>"""
        return EmailService.send_email(
            to=user_email,
            subject=f"[Graphifai] {title}",
            body=body,
            html=html,
        )

    @staticmethod
    def send_verification_email(email: str, token: str) -> bool:
        verify_url = _frontend_link(f"/verify/{token}")
        body = f"Verify your email: {verify_url}"
        html = f"""\
<html><body style="font-family:sans-serif;max-width:600px;margin:0 auto;">
<div style="background:#6366f1;padding:24px;text-align:center;">
<h1 style="color:#fff;margin:0;">Verify Your Email</h1>
</div>
<div style="padding:24px;background:#f9fafb;">
<p style="color:#374151;">Click below to verify your email address:</p>
<a href="{verify_url}" style="display:inline-block;padding:12px 24px;background:#6366f1;color:#fff;text-decoration:none;border-radius:6px;">Verify Email</a>
</div>
</body></html>"""
        return EmailService.send_email(
            to=email,
            subject="Verify your email",
            body=body,
            html=html,
        )

    @staticmethod
    def send_password_reset_email(email: str, token: str) -> bool:
        reset_url = _frontend_link(f"/reset-password/{token}")
        body = f"Reset your password: {reset_url}"
        html = f"""\
<html><body style="font-family:sans-serif;max-width:600px;margin:0 auto;">
<div style="background:#6366f1;padding:24px;text-align:center;">
<h1 style="color:#fff;margin:0;">Password Reset</h1>
</div>
<div style="padding:24px;background:#f9fafb;">
<p style="color:#374151;">Click below to reset your password:</p>
<a href="{reset_url}" style="display:inline-block;padding:12px 24px;background:#6366f1;color:#fff;text-decoration:none;border-radius:6px;">Reset Password</a>
</div>
</body></html>"""
        return EmailService.send_email(
            to=email,
            subject="Password Reset",
            body=body,
            html=html,
        )
