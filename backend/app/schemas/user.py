from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field

from app.schemas.common import TimestampMixin, UUIDMixin


class UserResponse(UUIDMixin, TimestampMixin):
    email: str
    username: str
    display_name: str
    avatar_url: str | None = None
    bio: str | None = None
    preferences: dict = {}
    is_active: bool
    is_verified: bool
    last_login: datetime | None = None
    # LLM config (api_key is never exposed)
    llm_base_url: str | None = None
    llm_model: str | None = None
    llm_api_key_set: bool = False


class UserUpdateRequest(BaseModel):
    display_name: str | None = Field(None, min_length=2, max_length=128)
    username: str | None = Field(None, min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    avatar_url: str | None = None
    bio: str | None = Field(None, max_length=500)
    preferences: dict | None = None


class LLMSettingsRequest(BaseModel):
    api_key: str | None = Field(None, description="LLM API key (stored encrypted at rest)")
    base_url: str | None = Field(None, description="LLM API base URL")
    model: str | None = Field(None, description="LLM model name")


class LLMSettingsResponse(BaseModel):
    base_url: str | None = None
    model: str | None = None
    api_key_set: bool = False


class LLMConfigItem(BaseModel):
    id: str
    name: str
    base_url: str
    api_key: str  # masked in responses
    model: str
    is_default: bool = False


class LLMConfigCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    base_url: str = Field(..., min_length=1)
    api_key: str = Field(..., min_length=1)
    model: str = Field(..., min_length=1)
    is_default: bool = False


class UserPreferences(BaseModel):
    theme: str = "system"
    language: str = "en"
    timezone: str = "UTC"
    webhook_url: str | None = None
    notifications: dict = {
        "training_complete": True,
        "prediction_ready": True,
        "dataset_processed": True,
        "member_joined": True,
        "email_digest": False,
    }


class SessionItem(BaseModel):
    id: str
    ip_address: str | None = None
    user_agent: str | None = None
    device_name: str | None = None
    is_active: bool = True
    created_at: datetime
    last_used_at: datetime | None = None


class LoginHistoryItem(BaseModel):
    id: str
    ip_address: str | None = None
    user_agent: str | None = None
    created_at: datetime
