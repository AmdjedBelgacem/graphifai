from fastapi import FastAPI, Depends
from sqlalchemy import text
from app.db.session import get_db

app = FastAPI()

@app.get("/test-db")
async def test_db(db=Depends(get_db)):
    result = await db.execute(text("SELECT 1 as val"))
    row = result.fetchone()
    return {"val": row[0]}
