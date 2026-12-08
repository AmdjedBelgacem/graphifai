from fastapi import FastAPI, Depends
from sqlalchemy import text
from app.db.session import get_db
from app.api.deps import get_current_user as _get_current_user
from app.models.user import User

app = FastAPI()

@app.get("/test-user")
async def test_user(
    user: User = Depends(_get_current_user),
    db = Depends(get_db),
):
    result = await db.execute(text("SELECT :uid as val"), {"uid": str(user.id)})
    row = result.fetchone()
    return {"user_id": str(user.id), "val": row[0]}
