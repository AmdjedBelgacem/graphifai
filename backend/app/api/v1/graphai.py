from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, resolve_workspace, RBACRequire
from app.core.config import settings
from app.db.session import get_db as get_db_session
from app.models.membership import Membership
from app.models.user import User
from app.models.workspace import Workspace

router = APIRouter()


class GraphaiContextData(BaseModel):
    type: str = Field(..., description="Element type: model_card, dataset_card, prediction_batch")
    label: str = Field(..., description="Human-readable label")
    data: dict = Field(default_factory=dict, description="Element data payload")
    page: str = Field(default="", description="Current page name")


class GraphaiRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=5000)
    context: GraphaiContextData
    history: list[dict] = Field(default_factory=list, description="Chat history from frontend")


class GraphaiChatMessage(BaseModel):
    role: str
    content: str
    timestamp: str


class GraphaiResponse(BaseModel):
    reply: str
    history: list[GraphaiChatMessage]


CONTEXT_SYSTEM_PROMPTS = {
    "model_card": (
        "You are an ML advisor. The user is looking at a machine learning model. "
        "Discuss the model's algorithm, task, status, metrics, and suitability. "
        "Suggest improvements or comparisons if relevant. Be concise and actionable."
    ),
    "dataset_card": (
        "You are a data analyst. The user is looking at a dataset. "
        "Discuss the dataset's size, format, status, and what analyses might be valuable. "
        "Be concise and actionable."
    ),
    "prediction_batch": (
        "You are an ML advisor. The user is looking at a prediction batch. "
        "Discuss the batch results, accuracy, error distribution, and potential issues. "
        "Be concise and actionable."
    ),
}

DEFAULT_SYSTEM_PROMPT = (
    "You are Graphai, an expert AI assistant for the Graphifai ML platform. "
    "You help users understand their data, models, and predictions. "
    "Be concise, actionable, and helpful. Use markdown formatting when appropriate."
)


def _resolve_llm_kwargs(user: User) -> dict:
    kwargs: dict = {}
    configs = user.llm_configs if isinstance(user.llm_configs, list) else []
    default_cfg = next((c for c in configs if c.get("is_default")), None)
    if default_cfg:
        kwargs["api_key"] = default_cfg["api_key"]
        kwargs["base_url"] = default_cfg["base_url"]
        kwargs["model"] = default_cfg["model"]
    elif user.llm_api_key:
        kwargs["api_key"] = user.llm_api_key
        if user.llm_base_url:
            kwargs["base_url"] = user.llm_base_url
        if user.llm_model:
            kwargs["model"] = user.llm_model
    return kwargs


def _build_context_block(context: GraphaiContextData) -> str:
    parts = [f"Element type: {context.type}", f"Label: {context.label}", f"Page: {context.page}"]
    if context.data:
        import json
        parts.append(f"Data:\n{json.dumps(context.data, indent=2, default=str)[:3000]}")
    return "\n".join(parts)


@router.post("/graphai", response_model=GraphaiResponse)
async def graphai_chat(
    request: GraphaiRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    user: User = Depends(get_current_user),
):
    from app.services.llm import LLMService

    system_prompt = CONTEXT_SYSTEM_PROMPTS.get(request.context.type, DEFAULT_SYSTEM_PROMPT)

    llm_kwargs = _resolve_llm_kwargs(user)
    llm = LLMService(**llm_kwargs)

    context_block = _build_context_block(request.context)

    messages = [{"role": "system", "content": system_prompt}]
    messages.append({
        "role": "user",
        "content": f"Context about the selected element:\n\n{context_block}",
    })

    for msg in request.history[-10:]:
        messages.append({"role": msg.get("role", "user"), "content": msg.get("content", "")})

    messages.append({"role": "user", "content": request.message})

    try:
        response = await llm.client.chat.completions.create(
            model=llm.model,
            messages=messages,
            temperature=0.3,
            max_tokens=2048,
        )
        reply = response.choices[0].message.content
    except Exception as e:
        error_str = str(e).lower()
        is_auth = any(kw in error_str for kw in ("403", "401", "unauthorized", "forbidden"))
        if is_auth or not settings.LLM_API_KEY:
            reply = (
                "I'd love to help, but the LLM is not configured yet. "
                "Set your API key in Settings > AI to enable Graphai."
            )
        else:
            reply = f"I encountered an error: {str(e)[:200]}. Please try again."

    now = datetime.now(timezone.utc).isoformat()
    updated_history = list(request.history)
    updated_history.append({"role": "user", "content": request.message, "timestamp": now})
    updated_history.append({"role": "assistant", "content": reply, "timestamp": now})

    return GraphaiResponse(
        reply=reply,
        history=[GraphaiChatMessage(**m) for m in updated_history],
    )
