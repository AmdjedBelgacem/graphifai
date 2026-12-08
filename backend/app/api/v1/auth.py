from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytz
from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.secrets import SecretError, seal, unseal
from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_password_reset_token,
    create_refresh_token,
    create_verification_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.db.session import get_db
from app.models.audit import AuditLog
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    OAuthCallback,
    RefreshRequest,
    ResetPasswordRequest,
    SignupRequest,
    TokenResponse,
)
from app.schemas.user import (
    UserResponse,
    UserUpdateRequest,
)
from app.schemas.auth import VerifyEmailRequest
from app.schemas.user import LLMConfigCreateRequest, LLMConfigItem, LLMSettingsRequest, LLMSettingsResponse
from app.services.auth import AuthService
from app.services.storage import StorageService
from app.api.deps import get_current_user as _get_current_user

_storage: StorageService | None = None


async def _get_storage() -> StorageService:
    global _storage
    if _storage is None:
        _storage = StorageService()
    return _storage


async def _resolve_avatar_url(key: str | None) -> str | None:
    if not key:
        return None
    if key.startswith("http://") or key.startswith("https://"):
        return key
    storage = await _get_storage()
    try:
        return await storage.get_public_url(key)
    except Exception:
        return key

router = APIRouter()


def _parse_device_name(ua: str | None) -> str | None:
    if not ua:
        return None
    ua_lower = ua.lower()
    if "iphone" in ua_lower:
        return "iPhone"
    if "ipad" in ua_lower:
        return "iPad"
    if "macintosh" in ua_lower or "mac os" in ua_lower:
        return "macOS"
    if "android" in ua_lower:
        return "Android"
    if "linux" in ua_lower:
        return "Linux"
    if "windows" in ua_lower:
        return "Windows"
    return None


async def _log_login(db: AsyncSession, user_id: uuid.UUID, request: Request):
    audit = AuditLog(
        user_id=user_id,
        action="login",
        resource_type="user",
        resource_id=str(user_id),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
    db.add(audit)


async def _create_session(db: AsyncSession, user_id: uuid.UUID, request: Request):
    import uuid
    from datetime import datetime
    import pytz

    ua = request.headers.get("user-agent")
    ip = request.client.host if request.client else None
    device = _parse_device_name(ua)
    now = datetime.now(pytz.UTC)
    sid = uuid.uuid4()

    await db.execute(
        text("INSERT INTO sessions (id, user_id, ip_address, user_agent, device_name, is_active, created_at) VALUES (:id, :uid, :ip, :ua, :device, true, :now)"),
        {"id": sid, "uid": user_id, "ip": ip, "ua": ua, "device": device, "now": now},
    )
    await db.flush()


async def _may_sign_up(db: AsyncSession, email: str) -> bool:
    """Hosted deployment only: ALLOWED_SIGNUP_EMAILS is "*" (anyone), the email (or its @domain) is in
    it, or someone invited it to a workspace and the invitation is still open."""
    from app.models.invitation import Invitation

    email = email.strip().lower()
    allowed = {e.strip().lower() for e in settings.ALLOWED_SIGNUP_EMAILS.split(",") if e.strip()}
    if "*" in allowed or email in allowed or ("@" + email.rsplit("@", 1)[-1]) in allowed:
        return True
    invited = await db.scalar(select(Invitation.id).where(
        func.lower(Invitation.email) == email,
        Invitation.accepted_at.is_(None),
        Invitation.expires_at > datetime.now(timezone.utc),
    ).limit(1))
    return invited is not None


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    body: SignupRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    if settings.hosted and not await _may_sign_up(db, body.email):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Sign-up on this test deployment is by invitation. Ask the owner to invite this email address.",
        )
    existing_email = await db.scalar(select(User).where(User.email == body.email))
    if existing_email:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered",
        )
    existing_username = await db.scalar(select(User).where(User.username == body.username))
    if existing_username:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username already taken",
        )
    user = User(
        email=body.email,
        username=body.username,
        hashed_password=hash_password(body.password),
        display_name=body.display_name,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    background_tasks.add_task(
        AuthService.send_verification_email, user.email, create_verification_token(user.id)
    )
    return UserResponse(
        id=user.id,
        email=user.email,
        username=user.username,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        bio=user.bio,
        preferences=user.preferences,
        is_active=user.is_active,
        is_verified=user.is_verified,
        last_login=user.last_login,
        created_at=user.created_at,
        updated_at=user.updated_at,
    )


@router.post("/login")
async def login(
    body: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    user = await db.scalar(select(User).where(User.email == body.email))
    if not user or not user.hashed_password or not verify_password(body.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated",
        )
    user.last_login = datetime.now(pytz.UTC)

    await _create_session(db, user.id, request)
    await _log_login(db, user.id, request)

    await db.commit()
    return TokenResponse(
        access_token=create_access_token(user.id),
        refresh_token=create_refresh_token(user.id),
    )


@router.post("/refresh")
async def refresh(body: RefreshRequest) -> TokenResponse:
    try:
        payload = decode_token(body.refresh_token)
        if payload.get("type") != "refresh":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token type",
            )
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token",
            )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )
    return TokenResponse(
        access_token=create_access_token(user_id),
        refresh_token=create_refresh_token(user_id),
    )


@router.post("/logout")
async def logout(
    user: User = Depends(_get_current_user),
) -> dict:
    return {"message": "Logged out successfully"}


@router.get("/verify/{token}")
async def verify_email(
    token: str,
    db: AsyncSession = Depends(get_db),
) -> dict:
    try:
        payload = decode_token(token)
        if payload.get("type") != "verify":
            raise HTTPException(status_code=400, detail="Invalid token type")
        user_id = payload.get("sub")
        user = await db.get(User, uuid.UUID(user_id))
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        user.is_verified = True
        await db.commit()
        return {"message": "Email verified successfully"}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid or expired token")


@router.post("/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = await db.scalar(select(User).where(User.email == body.email))
    if user:
        background_tasks.add_task(
            AuthService.send_password_reset_email, user.email, create_password_reset_token(user.id)
        )
    return {"message": "If the email exists, a reset link has been sent"}


@router.post("/reset-password")
async def reset_password(
    body: ResetPasswordRequest,
    db: AsyncSession = Depends(get_db),
) -> dict:
    try:
        payload = decode_token(body.token)
        if payload.get("type") != "reset":
            raise HTTPException(status_code=400, detail="Invalid token type")
        user_id = payload.get("sub")
        user = await db.get(User, uuid.UUID(user_id))
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        user.hashed_password = hash_password(body.new_password)
        await db.commit()
        return {"message": "Password reset successfully"}
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid or expired token")


@router.get("/me")
async def get_me(
    user: User = Depends(_get_current_user),
) -> UserResponse:
    avatar_url = await _resolve_avatar_url(user.avatar_url)
    return UserResponse(
        id=user.id,
        email=user.email,
        username=user.username,
        display_name=user.display_name,
        avatar_url=avatar_url,
        bio=user.bio,
        preferences=user.preferences,
        is_active=user.is_active,
        is_verified=user.is_verified,
        last_login=user.last_login,
        created_at=user.created_at,
        updated_at=user.updated_at,
        llm_base_url=user.llm_base_url,
        llm_model=user.llm_model,
        llm_api_key_set=bool(user.llm_api_key),
    )


@router.patch("/me")
async def update_me(
    body: UserUpdateRequest,
    user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    update_data = body.model_dump(exclude_unset=True)

    if "username" in update_data and update_data["username"] != user.username:
        existing = await db.scalar(select(User).where(User.username == update_data["username"]))
        if existing:
            raise HTTPException(status_code=409, detail="Username already taken")

    for field, value in update_data.items():
        setattr(user, field, value)
    await db.commit()
    await db.refresh(user)
    avatar_url = await _resolve_avatar_url(user.avatar_url)
    return UserResponse(
        id=user.id,
        email=user.email,
        username=user.username,
        display_name=user.display_name,
        avatar_url=avatar_url,
        bio=user.bio,
        preferences=user.preferences,
        is_active=user.is_active,
        is_verified=user.is_verified,
        last_login=user.last_login,
        created_at=user.created_at,
        updated_at=user.updated_at,
        llm_base_url=user.llm_base_url,
        llm_model=user.llm_model,
        llm_api_key_set=bool(user.llm_api_key),
    )


@router.get("/me/llm")
async def get_llm_settings(
    user: User = Depends(_get_current_user),
) -> LLMSettingsResponse:
    return LLMSettingsResponse(
        base_url=user.llm_base_url,
        model=user.llm_model,
        api_key_set=bool(user.llm_api_key),
    )


@router.patch("/me/llm")
async def update_llm_settings(
    body: LLMSettingsRequest,
    user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LLMSettingsResponse:
    if body.api_key is not None:
        user.llm_api_key = seal(body.api_key) if body.api_key else None
    if body.base_url is not None:
        user.llm_base_url = body.base_url if body.base_url else None
    if body.model is not None:
        user.llm_model = body.model if body.model else None
    await db.commit()
    await db.refresh(user)
    return LLMSettingsResponse(
        base_url=user.llm_base_url,
        model=user.llm_model,
        api_key_set=bool(user.llm_api_key),
    )


def _mask_key(key: str) -> str:
    try:
        key = unseal(key) or ""
    except SecretError:
        return "unreadable: enter it again"
    if len(key) <= 8:
        return "***"
    return key[:4] + "***" + key[-4:]


def _get_configs(user: User) -> list[dict]:
    raw = user.llm_configs
    if isinstance(raw, list):
        import copy
        return copy.deepcopy(raw)
    return []


def _serialize_config(cfg: dict) -> LLMConfigItem:
    return LLMConfigItem(
        id=cfg["id"],
        name=cfg["name"],
        base_url=cfg["base_url"],
        api_key=_mask_key(cfg["api_key"]),
        model=cfg["model"],
        is_default=cfg.get("is_default", False),
    )


@router.get("/me/llm/configs")
async def list_llm_configs(
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LLMConfigItem]:
    user = await db.get(User, current_user.id)
    configs = _get_configs(user)
    return [_serialize_config(c) for c in configs]


@router.post("/me/llm/configs", status_code=status.HTTP_201_CREATED)
async def add_llm_config(
    body: LLMConfigCreateRequest,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LLMConfigItem:
    user = await db.get(User, current_user.id)
    configs = _get_configs(user)
    new_id = str(uuid.uuid4())[:8]

    if body.is_default:
        for c in configs:
            c["is_default"] = False

    new_cfg = {
        "id": new_id,
        "name": body.name,
        "base_url": body.base_url,
        "api_key": seal(body.api_key),
        "model": body.model,
        "is_default": body.is_default,
    }
    configs.append(new_cfg)
    user.llm_configs = configs
    await db.commit()
    await db.refresh(user)
    return _serialize_config(new_cfg)


@router.delete("/me/llm/configs/{config_id}")
async def delete_llm_config(
    config_id: str,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = await db.get(User, current_user.id)
    configs = _get_configs(user)
    new_configs = [c for c in configs if c.get("id") != config_id]
    if len(new_configs) == len(configs):
        raise HTTPException(status_code=404, detail="Config not found")
    user.llm_configs = new_configs
    await db.commit()
    return {"message": "Deleted"}


@router.patch("/me/llm/configs/{config_id}")
async def set_default_llm_config(
    config_id: str,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = await db.get(User, current_user.id)
    configs = _get_configs(user)
    found = False
    for c in configs:
        if c.get("id") == config_id:
            c["is_default"] = True
            found = True
        else:
            c["is_default"] = False
    if not found:
        raise HTTPException(status_code=404, detail="Config not found")
    user.llm_configs = configs
    await db.commit()
    return {"message": "Default updated"}


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user = await db.get(User, current_user.id)
    if not verify_password(body.old_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Incorrect current password")
    user.hashed_password = hash_password(body.new_password)
    await db.commit()
    return {"message": "Password changed successfully"}


@router.post("/me/avatar", status_code=status.HTTP_201_CREATED)
async def upload_avatar(
    file: UploadFile,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from app.services.storage import StorageService

    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Avatar exceeds 5MB limit")

    ext = file.filename.rsplit(".", 1)[-1].lower() if file.filename else "png"
    if ext not in ("png", "jpg", "jpeg", "gif", "webp"):
        raise HTTPException(status_code=400, detail="Unsupported image format")

    storage = StorageService()
    key = f"avatars/{current_user.id}/{uuid.uuid4().hex}.{ext}"
    await storage.upload(key, content, content_type=file.content_type)

    user = await db.get(User, current_user.id)
    user.avatar_url = key
    await db.commit()

    avatar_url = await storage.get_public_url(key)
    return {"avatar_url": avatar_url}
