import io
import hashlib
from typing import BinaryIO, Optional
from contextlib import asynccontextmanager

from app.core.config import settings


class StorageService:
    def __init__(self):
        self.bucket = settings.S3_BUCKET
        self._client = None

    async def _get_client(self):
        if self._client is None:
            import aioboto3
            session = aioboto3.Session()
            self._client = session.client(
                "s3",
                endpoint_url=settings.S3_ENDPOINT,
                aws_access_key_id=settings.S3_ACCESS_KEY,
                aws_secret_access_key=settings.S3_SECRET_KEY,
                region_name=settings.S3_REGION,
                use_ssl=settings.S3_SECURE,
            )
        return self._client

    async def ensure_bucket(self) -> None:
        client = await self._get_client()
        try:
            await client.head_bucket(Bucket=self.bucket)
        except Exception:
            await client.create_bucket(Bucket=self.bucket)

    async def upload(self, key: str, data: bytes, content_type: Optional[str] = None) -> str:
        client = await self._get_client()
        kwargs = {
            "Bucket": self.bucket,
            "Key": key,
            "Body": data,
        }
        if content_type:
            kwargs["ContentType"] = content_type
        await client.put_object(**kwargs)
        return key

    async def download(self, key: str) -> bytes:
        client = await self._get_client()
        response = await client.get_object(Bucket=self.bucket, Key=key)
        return await response["Body"].read()

    async def delete(self, key: str) -> None:
        client = await self._get_client()
        await client.delete_object(Bucket=self.bucket, Key=key)

    async def generate_presigned_url(self, key: str, expires_in: int = 3600) -> str:
        client = await self._get_client()
        return await client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=expires_in,
        )

    async def generate_presigned_upload_url(self, key: str, expires_in: int = 3600) -> str:
        client = await self._get_client()
        return await client.generate_presigned_url(
            "put_object",
            Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=expires_in,
        )

    @staticmethod
    def compute_hash(data: bytes) -> str:
        return hashlib.sha256(data).hexdigest()


def get_storage() -> StorageService:
    return StorageService()
