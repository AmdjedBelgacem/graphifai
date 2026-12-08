import uuid

from sqlalchemy import NullPool
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

_engine = None


def _hosted_options() -> dict:
    """Supabase's pooler (Supavisor, transaction mode) hands each transaction to any server
    connection, so prepared statements can't be cached or reused by name, and a function
    instance that sleeps must not hold connections: no pool on our side."""
    return {
        "poolclass": NullPool,
        "connect_args": {
            "statement_cache_size": 0,
            "prepared_statement_name_func": lambda: f"__asyncpg_{uuid.uuid4().hex}__",
        },
    }


def get_engine():
    global _engine
    if _engine is None:
        if settings.hosted:
            _engine = create_async_engine(settings.DATABASE_URL, echo=settings.DB_ECHO, **_hosted_options())
        else:
            _engine = create_async_engine(
                settings.DATABASE_URL,
                pool_size=settings.DB_POOL_SIZE,
                max_overflow=settings.DB_MAX_OVERFLOW,
                pool_pre_ping=True,
                echo=settings.DB_ECHO,
                poolclass=NullPool if settings.ENVIRONMENT == "test" else None,
            )
    return _engine


async_session_factory = async_sessionmaker(
    get_engine(),
    class_=AsyncSession,
    expire_on_commit=False,
)


def create_async_session() -> async_sessionmaker[AsyncSession]:
    if settings.hosted:
        engine = create_async_engine(settings.DATABASE_URL, echo=settings.DB_ECHO, **_hosted_options())
    else:
        engine = create_async_engine(
            settings.DATABASE_URL,
            pool_pre_ping=True,
            echo=settings.DB_ECHO,
            poolclass=NullPool,
        )
    return async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def get_db() -> AsyncSession:
    async with async_session_factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
