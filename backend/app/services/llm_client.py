from __future__ import annotations

try:
    from langfuse.openai import AsyncOpenAI as LangfuseAsyncOpenAI
    _has_langfuse = True
except ImportError:
    _has_langfuse = False

from openai import AsyncOpenAI


def create_llm_client(api_key: str, base_url: str, **kwargs) -> AsyncOpenAI:
    """Create an AsyncOpenAI client, optionally instrumented with Langfuse.

    When Langfuse credentials are configured (via env vars or settings),
    returns a Langfuse-wrapped client for automatic trace/cost/performance
    tracking.  Falls back to the plain AsyncOpenAI client otherwise.
    """
    from app.core.config import settings

    if _has_langfuse and settings.LANGFUSE_SECRET_KEY and settings.LANGFUSE_PUBLIC_KEY:
        return LangfuseAsyncOpenAI(api_key=api_key, base_url=base_url, **kwargs)
    return AsyncOpenAI(api_key=api_key, base_url=base_url, **kwargs)
