from __future__ import annotations

import hashlib
import os
import uuid
from io import BytesIO
from pathlib import Path

from app.core.config import settings

try:
    import aioboto3
    from botocore.config import Config as BotoConfig
    from botocore.exceptions import ClientError, EndpointConnectionError

    HAS_S3 = True
except ImportError:
    HAS_S3 = False


class StorageService:
    LOCAL_STORAGE_DIR = Path(settings.BASE_DIR) / "storage"

    def __init__(self):
        self.bucket = settings.S3_BUCKET
        self.endpoint = settings.S3_ENDPOINT
        self.access_key = settings.S3_ACCESS_KEY
        self.secret_key = settings.S3_SECRET_KEY
        self.region = settings.S3_REGION
        self.secure = settings.S3_SECURE
        self._check_local = True
        self._using_local = False

    async def _use_local_storage(self) -> bool:
        return not HAS_S3

    async def _ensure_local(self):
        if self._check_local:
            self.LOCAL_STORAGE_DIR.mkdir(parents=True, exist_ok=True)
            self._check_local = False

    def _local_path(self, key: str) -> Path:
        return self.LOCAL_STORAGE_DIR / key

    async def _get_client(self):
        if not HAS_S3:
            raise RuntimeError("aioboto3 not installed")
        session = aioboto3.Session(
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
            region_name=self.region,
        )
        return session.client(
            "s3",
            endpoint_url=self.endpoint,
            use_ssl=self.secure,
            config=BotoConfig(
                max_pool_connections=50,
                connect_timeout=5,
                read_timeout=10,
                retries={"max_attempts": 1, "mode": "adaptive"},
            ),
        )

    async def _ensure_bucket(self):
        if self._using_local or await self._use_local_storage():
            return
        try:
            async with await self._get_client() as s3:
                try:
                    await s3.head_bucket(Bucket=self.bucket)
                except Exception:
                    await s3.create_bucket(Bucket=self.bucket)
                    print(f"Created S3 bucket: {self.bucket}")
        except Exception as e:
            print(f"Warning: S3 not available ({e}), falling back to local storage")
            self._using_local = True

    async def upload(
        self,
        key: str,
        data: bytes,
        content_type: str | None = None,
        metadata: dict | None = None,
    ) -> str:
        if await self._use_local_storage() or self._using_local:
            await self._ensure_local()
            path = self._local_path(key)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            return key
        await self._ensure_bucket()
        if self._using_local:
            await self._ensure_local()
            path = self._local_path(key)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            return key
        async with await self._get_client() as s3:
            extra_args = {}
            if content_type:
                extra_args["ContentType"] = content_type
            if metadata:
                extra_args["Metadata"] = metadata
            await s3.put_object(
                Bucket=self.bucket,
                Key=key,
                Body=data,
                **extra_args,
            )
        return key

    async def download(self, key: str) -> bytes:
        if self._using_local or not HAS_S3:
            path = self._local_path(key)
            if path.exists():
                return path.read_bytes()
            raise FileNotFoundError(f"Storage key not found: {key}")
        async with await self._get_client() as s3:
            response = await s3.get_object(Bucket=self.bucket, Key=key)
            return await response["Body"].read()

    async def delete(self, key: str) -> None:
        if self._using_local or not HAS_S3:
            path = self._local_path(key)
            if path.exists():
                path.unlink()
            return
        async with await self._get_client() as s3:
            await s3.delete_object(Bucket=self.bucket, Key=key)

    async def list_files(self, prefix: str) -> list[str]:
        if self._using_local or not HAS_S3:
            base = self.LOCAL_STORAGE_DIR / prefix
            if base.exists():
                return [str(p.relative_to(self.LOCAL_STORAGE_DIR)) for p in base.rglob("*") if p.is_file()]
            return []
        async with await self._get_client() as s3:
            response = await s3.list_objects_v2(
                Bucket=self.bucket, Prefix=prefix
            )
            if "Contents" not in response:
                return []
            return [obj["Key"] for obj in response["Contents"]]

    async def get_presigned_upload_url(
        self, key: str, expires_in: int = 3600
    ) -> str:
        if self._using_local or not HAS_S3:
            raise NotImplementedError("Presigned URLs not available in local storage mode")
        async with await self._get_client() as s3:
            return await s3.generate_presigned_url(
                "put_object",
                Params={"Bucket": self.bucket, "Key": key},
                ExpiresIn=expires_in,
            )

    async def get_presigned_download_url(
        self, key: str, expires_in: int = 3600
    ) -> str:
        if self._using_local or not HAS_S3:
            raise NotImplementedError("Presigned URLs not available in local storage mode")
        async with await self._get_client() as s3:
            return await s3.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket, "Key": key},
                ExpiresIn=expires_in,
            )

    @staticmethod
    def compute_hash(data: bytes) -> str:
        return hashlib.sha256(data).hexdigest()

    async def get_public_url(self, key: str) -> str:
        if self._using_local or not HAS_S3:
            return f"/api/v1/storage/{key}"
        async with await self._get_client() as s3:
            return await s3.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket, "Key": key},
                ExpiresIn=86400,
            )

    @staticmethod
    def generate_key(
        workspace_id: uuid.UUID,
        resource_type: str,
        filename: str,
    ) -> str:
        ext = Path(filename).suffix
        unique_id = uuid.uuid4().hex
        return f"{resource_type}/{workspace_id}/{unique_id}{ext}"
