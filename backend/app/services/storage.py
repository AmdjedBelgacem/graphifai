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


class SupabaseStorage:
    """Supabase Storage over its REST API, with the service-role key the Vercel integration
    injects (never sent to browsers). Used on the hosted deployment only; there is no local-disk
    fallback there (the function filesystem is read-only and thrown away)."""

    def __init__(self):
        if not (settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY):
            raise RuntimeError("Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).")
        self.base = settings.SUPABASE_URL.rstrip("/") + "/storage/v1"
        self.bucket = settings.SUPABASE_BUCKET
        key = settings.SUPABASE_SERVICE_ROLE_KEY
        self.headers = {"Authorization": f"Bearer {key}", "apikey": key}

    def _client(self, timeout: float = 60.0):
        import httpx

        return httpx.AsyncClient(headers=self.headers, timeout=timeout)

    @staticmethod
    def _quote(key: str) -> str:
        from urllib.parse import quote

        return quote(key, safe="/")

    async def ensure_bucket(self) -> None:
        async with self._client() as c:
            r = await c.get(f"{self.base}/bucket/{self.bucket}")
            if r.status_code == 200:
                return
            r = await c.post(f"{self.base}/bucket", json={
                "id": self.bucket, "name": self.bucket, "public": False,
                "file_size_limit": settings.SUPABASE_MAX_UPLOAD_MB * 1024 * 1024,
            })
            if r.status_code not in (200, 201) and "already exists" not in r.text.lower():
                raise RuntimeError(f"Could not create the storage bucket: {r.status_code} {r.text[:200]}")

    async def upload(self, key: str, data: bytes, content_type: str | None = None) -> str:
        async with self._client(timeout=120.0) as c:
            r = await c.post(f"{self.base}/object/{self.bucket}/{self._quote(key)}", content=data,
                             headers={"content-type": content_type or "application/octet-stream", "x-upsert": "true"})
        if r.status_code not in (200, 201):
            raise RuntimeError(f"Storage upload failed: {r.status_code} {r.text[:200]}")
        return key

    async def download(self, key: str) -> bytes:
        async with self._client(timeout=120.0) as c:
            r = await c.get(f"{self.base}/object/authenticated/{self.bucket}/{self._quote(key)}")
        if r.status_code in (400, 404):
            raise FileNotFoundError(f"Storage key not found: {key}")
        if r.status_code != 200:
            raise RuntimeError(f"Storage download failed: {r.status_code} {r.text[:200]}")
        return r.content

    async def size(self, key: str) -> int | None:
        async with self._client() as c:
            r = await c.head(f"{self.base}/object/authenticated/{self.bucket}/{self._quote(key)}")
        if r.status_code != 200:
            return None
        return int(r.headers.get("content-length") or 0)

    async def delete(self, key: str) -> None:
        async with self._client() as c:
            await c.request("DELETE", f"{self.base}/object/{self.bucket}", json={"prefixes": [key]})

    async def list_files(self, prefix: str) -> list[str]:
        async with self._client() as c:
            r = await c.post(f"{self.base}/object/list/{self.bucket}",
                             json={"prefix": prefix.rstrip("/"), "limit": 1000})
        if r.status_code != 200:
            return []
        base = prefix.rstrip("/")
        return [f"{base}/{item['name']}" for item in r.json() if item.get("id")]

    async def signed_upload(self, key: str) -> str:
        """A URL the browser PUTs the file to (valid two hours, once)."""
        async with self._client() as c:
            r = await c.post(f"{self.base}/object/upload/sign/{self.bucket}/{self._quote(key)}")
        if r.status_code != 200:
            raise RuntimeError(f"Could not sign the upload: {r.status_code} {r.text[:200]}")
        return self.base + r.json()["url"]

    async def signed_download(self, key: str, expires_in: int) -> str:
        async with self._client() as c:
            r = await c.post(f"{self.base}/object/sign/{self.bucket}/{self._quote(key)}", json={"expiresIn": expires_in})
        if r.status_code != 200:
            raise RuntimeError(f"Could not sign the download: {r.status_code} {r.text[:200]}")
        return self.base + r.json()["signedURL"]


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
        if settings.hosted:
            return await SupabaseStorage().upload(key, data, content_type)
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
        if settings.hosted:
            return await SupabaseStorage().download(key)
        if self._using_local or not HAS_S3:
            path = self._local_path(key)
            if path.exists():
                return path.read_bytes()
            raise FileNotFoundError(f"Storage key not found: {key}")
        async with await self._get_client() as s3:
            response = await s3.get_object(Bucket=self.bucket, Key=key)
            return await response["Body"].read()

    async def delete(self, key: str) -> None:
        if settings.hosted:
            return await SupabaseStorage().delete(key)
        if self._using_local or not HAS_S3:
            path = self._local_path(key)
            if path.exists():
                path.unlink()
            return
        async with await self._get_client() as s3:
            await s3.delete_object(Bucket=self.bucket, Key=key)

    async def list_files(self, prefix: str) -> list[str]:
        if settings.hosted:
            return await SupabaseStorage().list_files(prefix)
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
        if settings.hosted:  # avatars and logos: a long-lived signed link (the bucket is private)
            return await SupabaseStorage().signed_download(key, 10 * 365 * 86400)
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
