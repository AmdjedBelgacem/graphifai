"""Kaggle with the person's own account (official ``kagglesdk``).

* Credentials are per person, never the server's: ``client()`` sets them on the SDK session itself, so the
  SDK's fallbacks (``KAGGLE_API_TOKEN``, ``~/.kaggle/...`` on this machine) are never used. Either an API
  token (``KGAT_…``, sent as a bearer token) or the classic username + key from ``kaggle.json``.
* ``fetch_competition``: title, metric, deadline and the brief (overview + evaluation pages), plus the
  data files with their sizes; ``pick_files`` finds train / test / sample submission by name.
* ``download``: one file, refused past ``MAX_FILE_BYTES`` before and while reading; a zip with one table
  inside is unpacked in memory (size checked, no paths written).
* ``submit``: upload ``submission.csv`` and create the submission; ``submissions`` / ``limits`` read the
  scores and today's quota. Only ever called from an explicit request of the person.

Every failure is a ``KaggleError`` with a sentence a person can act on.
"""
from __future__ import annotations

import html
import io
import json
import re
import zipfile
from dataclasses import dataclass

MAX_FILE_BYTES = 500 * 1024 * 1024  # same as an upload
MAX_TOTAL_BYTES = 1024 * 1024 * 1024
TABLE_EXTENSIONS = (".csv", ".parquet", ".csv.zip", ".zip")
_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,99}$")


class KaggleError(Exception):
    pass


@dataclass
class Credentials:
    username: str | None = None
    key: str | None = None
    token: str | None = None

    def to_json(self) -> str:
        return json.dumps({k: v for k, v in self.__dict__.items() if v})

    @classmethod
    def from_json(cls, text: str) -> "Credentials":
        return cls(**json.loads(text))

    @property
    def kind(self) -> str:
        return "token" if self.token else "key"


def parse_credentials(*, username: str | None = None, key: str | None = None, token: str | None = None,
                      kaggle_json: str | None = None) -> Credentials:
    """An API token, or username + key, or the contents of kaggle.json."""
    if kaggle_json and kaggle_json.strip():
        try:
            data = json.loads(kaggle_json)
            username, key = str(data["username"]).strip(), str(data["key"]).strip()
        except (ValueError, KeyError, TypeError):
            raise KaggleError('That isn\'t a kaggle.json file: it should look like {"username": "…", "key": "…"}.')
    token = (token or "").strip() or None
    username, key = (username or "").strip() or None, (key or "").strip() or None
    if token:
        if re.search(r"\s", token) or len(token) < 20:
            raise KaggleError("That doesn't look like a Kaggle API token.")
        return Credentials(username=username, token=token)
    if not username or not key:
        raise KaggleError("Enter an API token, or your Kaggle username with its API key.")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", username) or not re.fullmatch(r"[A-Za-z0-9]{16,128}", key):
        raise KaggleError("That username or key doesn't look like Kaggle's (the key is 32 letters and digits).")
    return Credentials(username=username, key=key)


def client(creds: Credentials):
    """A KaggleClient that only ever uses ``creds`` (production endpoint)."""
    from kagglesdk import KaggleClient, KaggleEnv
    from kagglesdk.kaggle_http_client import KaggleHttpClient

    kc = KaggleClient(env=KaggleEnv.PROD, username=creds.username, password=creds.key, api_token=creds.token)
    http = kc.http_client()

    def fill_auth():
        http._session.auth = KaggleHttpClient.BearerAuth(creds.token) if creds.token else (creds.username, creds.key)
        http._signed_in = True

    http._try_fill_auth = fill_auth  # never the env / ~/.kaggle fallbacks
    return kc


def competition_slug(text: str) -> str:
    """'titanic', 'https://www.kaggle.com/competitions/titanic/data' or '/c/titanic' → 'titanic'."""
    text = (text or "").strip()
    m = re.search(r"kaggle\.com/(?:competitions|c)/([A-Za-z0-9-]+)", text) or re.search(r"^/?(?:c/)?([A-Za-z0-9-]+)/?$", text)
    slug = m.group(1).lower() if m else ""
    if not _SLUG.match(slug):
        raise KaggleError("Give the competition's address (kaggle.com/competitions/…) or its short name.")
    return slug


def _plain(err: Exception, slug: str | None = None) -> KaggleError:
    import requests

    status = getattr(getattr(err, "response", None), "status_code", None)
    where = f"kaggle.com/competitions/{slug}" if slug else "kaggle.com"
    if status == 401:
        return KaggleError("Kaggle refused the key. Check it (or enter a new one) in Settings → Kaggle.")
    if status == 403:
        return KaggleError(f"Kaggle says no: join the competition and accept its rules at {where}/rules, then try again.")
    if status == 404:
        return KaggleError(f"Kaggle has no competition at {where}.")
    if status == 429:
        return KaggleError("Kaggle is limiting requests right now; try again in a few minutes.")
    if isinstance(err, (requests.ConnectionError, requests.Timeout)):
        return KaggleError("Kaggle didn't answer. Check the connection and try again.")
    if isinstance(err, KaggleError):
        return err
    return KaggleError(f"Kaggle returned an error{f' ({status})' if status else ''}: {str(err)[:200]}")


def verify(creds: Credentials) -> None:
    """One signed-in read (the competitions you entered); raises KaggleError if Kaggle refuses."""
    from kagglesdk.competitions.types.competition_api_service import ApiListCompetitionsRequest
    from kagglesdk.competitions.types.competition_enums import CompetitionListTab

    req = ApiListCompetitionsRequest()
    req.group = CompetitionListTab.COMPETITION_LIST_TAB_ENTERED
    req.page_size = 1
    try:
        with client(creds) as kc:
            kc.competitions.competition_api_client.list_competitions(req)
    except Exception as e:
        raise _plain(e) from e


def _text(content: str) -> str:
    """Kaggle pages are markdown or HTML: keep the words."""
    content = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", content or "", flags=re.S | re.I)
    content = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>", "\n", content, flags=re.I)
    content = html.unescape(re.sub(r"<[^>]+>", " ", content))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n\n", content)).strip()


def fetch_competition(creds: Credentials, slug: str) -> dict:
    from kagglesdk.competitions.types.competition_api_service import (
        ApiGetCompetitionRequest, ApiListCompetitionPagesRequest, ApiListDataFilesRequest)

    try:
        with client(creds) as kc:
            api = kc.competitions.competition_api_client
            req = ApiGetCompetitionRequest()
            req.competition_name = slug
            comp = api.get_competition(req)
            pages_req = ApiListCompetitionPagesRequest()
            pages_req.competition_name = slug
            try:
                pages = api.list_competition_pages(pages_req).pages or []
            except Exception:
                pages = []
            files, token = [], None
            for _ in range(20):
                files_req = ApiListDataFilesRequest()
                files_req.competition_name = slug
                files_req.page_size = 200
                if token:
                    files_req.page_token = token
                resp = api.list_data_files(files_req)
                files += [{"name": f.name, "bytes": int(f.total_bytes or 0)} for f in resp.files or []]
                token = resp.next_page_token
                if not token:
                    break
    except Exception as e:
        raise _plain(e, slug) from e
    wanted = [p for p in pages if (p.name or "").lower() in ("description", "overview", "evaluation", "abstract")] or pages
    brief = "\n\n".join(f"{p.name}\n{_text(p.content)}" for p in wanted if p.content)
    if comp.evaluation_metric and comp.evaluation_metric.lower() not in brief.lower():
        brief += f"\n\nSubmissions are evaluated on {comp.evaluation_metric}."
    return {
        "competition": slug,
        "title": comp.title or slug,
        "url": f"https://www.kaggle.com/competitions/{slug}",
        "metric": comp.evaluation_metric or None,
        "deadline": comp.deadline.isoformat() if getattr(comp, "deadline", None) else None,
        "max_daily_submissions": comp.max_daily_submissions or None,
        "kernels_only": bool(comp.is_kernels_submissions_only),
        "submissions_disabled": bool(comp.submissions_disabled),
        "brief": (comp.description + "\n\n" if comp.description else "") + brief,
        "files": files,
    }


def _stem(name: str) -> str:
    base = name.rsplit("/", 1)[-1].lower()
    for ext in (".csv.zip", ".parquet", ".csv", ".zip"):
        if base.endswith(ext):
            return base[: -len(ext)]
    return base


def pick_files(files: list[dict]) -> dict:
    """train / test / sample submission by name; everything else is listed as left out."""
    tables = [f for f in files if f["name"].lower().endswith(TABLE_EXTENSIONS)]

    def find(*patterns):
        for pattern in patterns:
            hits = [f for f in tables if re.fullmatch(pattern, _stem(f["name"]))]
            if hits:
                return min(hits, key=lambda f: len(f["name"]))
        return None

    sample = find(r"sample_?submission.*", r".*sample_?submission.*", r".*submission.*sample.*")
    train = find(r"train", r"train[_-]?(data|set|v\d+)?", r".*train.*")
    test = find(r"test", r"test[_-]?(data|set|v\d+)?", r"(?!.*sample).*test.*")
    picked = {"train": train, "test": test, "sample": sample}
    used = {f["name"] for f in picked.values() if f}
    missing = [k for k in ("train", "test") if not picked[k]]
    if missing:
        names = ", ".join(f["name"] for f in files[:12]) or "none"
        raise KaggleError(f"Couldn't find the {' and '.join(missing)} file among this competition's files ({names}). "
                          "Competition mode needs one training table and one test table.")
    total = sum(f["bytes"] for f in picked.values() if f)
    big = [f for f in picked.values() if f and f["bytes"] > MAX_FILE_BYTES]
    if big or total > MAX_TOTAL_BYTES:
        raise KaggleError("These files are too big for competition mode (at most 500 MB a file, 1 GB in all): "
                          + ", ".join(f"{f['name']} {f['bytes'] / 1e6:,.0f} MB" for f in picked.values() if f) + ".")
    return {**picked, "left_out": [f["name"] for f in files if f["name"] not in used]}


def _unzip(content: bytes, name: str) -> tuple[bytes, str]:
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        members = [m for m in z.infolist() if not m.is_dir() and not m.filename.startswith("__MACOSX")
                   and m.filename.lower().endswith((".csv", ".parquet"))]
        if len(members) != 1:
            raise KaggleError(f"{name} holds {len(members)} tables; competition mode reads one table per file.")
        member = members[0]
        if member.file_size > MAX_FILE_BYTES:
            raise KaggleError(f"{member.filename} is {member.file_size / 1e6:,.0f} MB unpacked: over the 500 MB limit.")
        with z.open(member) as fh:
            data = fh.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            raise KaggleError(f"{member.filename} is over the 500 MB limit unpacked.")
        return data, member.filename.rsplit("/", 1)[-1]


def download(creds: Credentials, slug: str, name: str) -> tuple[bytes, str]:
    """(content, file name); a zip with one table inside comes back unpacked."""
    from kagglesdk.competitions.types.competition_api_service import ApiDownloadDataFileRequest

    req = ApiDownloadDataFileRequest()
    req.competition_name = slug
    req.file_name = name
    try:
        with client(creds) as kc:
            response = kc.competitions.competition_api_client.download_data_file(req)
            chunks, size = [], 0
            for chunk in response.iter_content(1024 * 1024):
                size += len(chunk)
                if size > MAX_FILE_BYTES:
                    response.close()
                    raise KaggleError(f"{name} is over the 500 MB limit.")
                chunks.append(chunk)
    except KaggleError:
        raise
    except Exception as e:
        raise _plain(e, slug) from e
    content = b"".join(chunks)
    if content[:2] == b"PK":
        return _unzip(content, name)
    return content, name.rsplit("/", 1)[-1]


def submit(creds: Credentials, slug: str, content: bytes, message: str, *, file_name: str = "submission.csv") -> dict:
    import time

    import requests
    from kagglesdk.competitions.types.competition_api_service import (
        ApiCreateSubmissionRequest, ApiStartSubmissionUploadRequest)

    try:
        with client(creds) as kc:
            api = kc.competitions.competition_api_client
            start = ApiStartSubmissionUploadRequest()
            start.competition_name = slug
            start.file_name = file_name
            start.content_length = len(content)
            start.last_modified_epoch_seconds = int(time.time())
            upload = api.start_submission_upload(start)
            put = requests.put(upload.create_url, data=content, timeout=120)
            if put.status_code not in (200, 201):
                raise KaggleError(f"Kaggle didn't accept the upload ({put.status_code}). Try again.")
            create = ApiCreateSubmissionRequest()
            create.competition_name = slug
            create.blob_file_tokens = upload.token
            create.submission_description = message[:500]
            done = api.create_submission(create)
    except KaggleError:
        raise
    except Exception as e:
        raise _plain(e, slug) from e
    return {"ref": done.ref or None, "message": done.message or ""}


def _status(value) -> str:
    name = getattr(value, "name", str(value)).lower()
    return {"pending": "pending", "complete": "complete", "error": "error"}.get(name, name)


def submissions(creds: Credentials, slug: str, limit: int = 20) -> list[dict]:
    from kagglesdk.competitions.types.competition_api_service import ApiListSubmissionsRequest

    req = ApiListSubmissionsRequest()
    req.competition_name = slug
    req.page_size = limit
    try:
        with client(creds) as kc:
            subs = kc.competitions.competition_api_client.list_submissions(req).submissions or []
    except Exception as e:
        raise _plain(e, slug) from e

    def score(v):
        try:
            return float(v) if v not in (None, "") else None
        except (TypeError, ValueError):
            return None

    return [{"ref": s.ref, "date": s.date.isoformat() if s.date else None, "description": s.description or "",
             "file_name": s.file_name or "", "status": _status(s.status), "public_score": score(s.public_score),
             "private_score": score(s.private_score), "error": s.error_description or None} for s in subs]


def limits(creds: Credentials, slug: str) -> dict | None:
    from kagglesdk.competitions.types.competition_api_service import ApiGetSubmissionLimitsRequest

    req = ApiGetSubmissionLimitsRequest()
    req.competition_name = slug
    try:
        with client(creds) as kc:
            lim = kc.competitions.competition_api_client.get_submission_limits(req)
    except Exception:
        return None  # informative only
    return {"allowed_now": lim.num_allowed_now, "today": lim.num_today}
