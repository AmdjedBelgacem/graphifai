import uuid
from typing import Annotated, AsyncGenerator, Optional

from fastapi import Depends, HTTPException, Query, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import verify_token
from app.db.session import get_db
from app.models.user import User
from app.models.membership import Membership, ROLE_PERMISSIONS

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_PREFIX}/auth/login",
    auto_error=False,
)


async def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise credentials_exception

    payload = verify_token(token, expected_type="access")
    if not payload:
        raise credentials_exception

    user_id = payload.get("sub")
    if not user_id:
        raise credentials_exception

    user = await db.get(User, uuid.UUID(user_id))
    if not user or not user.is_active:
        raise credentials_exception
    return user


async def get_optional_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> Optional[User]:
    if not token:
        return None
    payload = verify_token(token, expected_type="access")
    if not payload:
        return None
    user_id = payload.get("sub")
    if not user_id:
        return None
    return await db.get(User, uuid.UUID(user_id))


class RBACRequire:
    def __init__(self, permission: str):
        self.permission = permission

    async def __call__(
        self,
        workspace_id: str,
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> Membership:
        result = await db.execute(
            select(Membership).where(
                Membership.user_id == user.id,
                Membership.workspace_id == uuid.UUID(workspace_id),
            )
        )
        membership = result.scalar_one_or_none()
        if not membership:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not a member of this workspace",
            )
        perms = ROLE_PERMISSIONS.get(membership.role, set())
        if self.permission not in perms:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission denied: {self.permission} required",
            )
        return membership


PaginationParams = Annotated[
    dict,
    Depends(
        lambda offset: dict(
            offset=max(0, offset),
            limit=min(100, max(1, limit)),
        )
    ),
]


async def pagination_params(
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
) -> dict:
    return {"offset": offset, "limit": limit}
