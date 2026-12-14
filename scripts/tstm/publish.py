#!/usr/bin/env python
"""Publish Auto-TSTM guidance to Cloudflare R2 from the scheduled GitHub Actions run.

This is the off-VPS counterpart of the ingestion loop in ``server/tstm-ingestion.js``. For each
supported day it asks ``server/weather/generate_tstm.py`` for the newest REFS cycle whose SPC
posting buffer has elapsed, then writes the result to a stable key. The next successful run
overwrites that key, so storage stays at one object per day and nothing ever needs deleting.

Safety rules:

- Nothing is written until the generated result is complete and inside the caps. A failed,
  partial or empty run therefore leaves the last good object in place.
- The publisher never deletes. Stable keys are overwritten in place.
- An identical run is not rewritten, and an older run never replaces a newer stored run.
- The caps are constants, not settings, so a bad generator result cannot grow storage.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Protocol

REPO_ROOT = Path(__file__).resolve().parents[2]
GENERATOR = REPO_ROOT / "server" / "weather" / "generate_tstm.py"

SUPPORTED_DAYS = (1, 2)
PERIOD = "full"
BUFFER_HOURS = 2
REFS_CYCLE_HOURS = 6
GENERATOR_TIMEOUT_SECONDS = 600

KEY_PREFIX = "tstm/v1/"
# Hard caps. One object per day is written, so the prefix holds at most two live objects. The object
# cap refuses to publish if anything else has appeared under the prefix. Keep these in step with
# cloudflare/tstm-worker.mjs, which refuses to serve an object larger than MAX_OBJECT_BYTES.
MAX_OBJECT_BYTES = 1024 * 1024
MAX_FEATURES = 2000
MAX_PREFIX_OBJECTS = 8

RUN_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
MISSING_OBJECT_CODES = {"404", "NoSuchKey", "NotFound"}


class CapError(RuntimeError):
    """A generated result or the bucket prefix breaks a hard cap. Nothing is written."""


class GeneratorError(RuntimeError):
    """The generator failed, or printed output that is not a usable result."""


@dataclass(frozen=True)
class Candidate:
    day: int
    run: str


class ObjectStore(Protocol):
    def stored_run(self, key: str) -> str | None: ...
    def list_keys(self, prefix: str, limit: int) -> list[str]: ...
    def put_json(self, key: str, body: bytes, run: str) -> None: ...


def format_run(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def _floor_to_refs_cycle(moment: datetime) -> datetime:
    hour = moment.hour - moment.hour % REFS_CYCLE_HOURS
    return moment.replace(hour=hour, minute=0, second=0, microsecond=0)


def _latest_refs_12z(moment: datetime) -> datetime:
    noon = moment.replace(hour=12, minute=0, second=0, microsecond=0)
    return noon if moment >= noon else noon - timedelta(days=1)


def candidate_runs(now: datetime, buffer_hours: int = BUFFER_HOURS) -> list[Candidate]:
    """The Day 1 and Day 2 runs to attempt now. Mirrors ``computeCandidateRuns`` in tstm-ingestion.js."""
    available_from = now.astimezone(timezone.utc) - timedelta(hours=buffer_hours)
    return [
        Candidate(day=1, run=format_run(_floor_to_refs_cycle(available_from))),
        Candidate(day=2, run=format_run(_latest_refs_12z(available_from))),
    ]


def object_key(day: int) -> str:
    return f"{KEY_PREFIX}day{day}/{PERIOD}.json"


def is_run_complete(result: Any) -> bool:
    """Mirrors ``isRunComplete`` in server/tstm-ingestion.js."""
    if not isinstance(result, dict):
        return False
    features = result.get("features")
    if not isinstance(features, list) or not features:
        return False
    completeness = result.get("completeness")
    return not (isinstance(completeness, dict) and completeness.get("complete") is False)


def validate_result(result: dict[str, Any]) -> None:
    run = result.get("run")
    if not isinstance(run, str) or not RUN_PATTERN.match(run):
        raise GeneratorError("generator result has no usable run")
    if not isinstance(result.get("effectiveEnd"), str):
        raise GeneratorError("generator result has no effectiveEnd")


def build_object(result: dict[str, Any], day: int, now: datetime) -> dict[str, Any]:
    """The stored object. Same shape as ``buildCacheData`` on the VPS, so the read Worker serves it unchanged."""
    return {
        "run": result["run"],
        "day": day,
        "period": PERIOD,
        "features": result["features"],
        "effectiveStart": result.get("effectiveStart"),
        "effectiveEnd": result["effectiveEnd"],
        "forecastHours": result["forecastHours"] if isinstance(result.get("forecastHours"), list) else [],
        "warnings": result["warnings"] if isinstance(result.get("warnings"), list) else [],
        "thresholds": result.get("thresholds"),
        "sources": result["sources"] if isinstance(result.get("sources"), dict) else {},
        "generatedAt": result.get("generatedAt"),
        "ingestedAt": now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
        "complete": True,
        "domain": result.get("domain") or "conus",
    }


def encode_object(obj: dict[str, Any]) -> bytes:
    """Enforces the feature and byte caps before any R2 call, then returns the compact JSON body."""
    if len(obj["features"]) > MAX_FEATURES:
        raise CapError(f"{len(obj['features'])} features exceeds the cap of {MAX_FEATURES}")
    body = json.dumps(obj, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(body) > MAX_OBJECT_BYTES:
        raise CapError(f"{len(body)} bytes exceeds the object cap of {MAX_OBJECT_BYTES}")
    return body


def check_prefix_cap(store: ObjectStore) -> None:
    """Refuses to write when the prefix already holds more objects than the cap allows."""
    keys = store.list_keys(KEY_PREFIX, MAX_PREFIX_OBJECTS + 1)
    if len(keys) > MAX_PREFIX_OBJECTS:
        raise CapError(f"prefix {KEY_PREFIX} holds more than {MAX_PREFIX_OBJECTS} objects")


def run_generator(payload: dict[str, Any], runner: Callable[..., Any] = subprocess.run) -> dict[str, Any]:
    """Runs generate_tstm.py the way the VPS server does: payload on stdin, JSON on stdout."""
    proc = runner(
        [sys.executable, str(GENERATOR), "--ingestion-mode"],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=GENERATOR_TIMEOUT_SECONDS,
        check=False,
    )
    if proc.returncode != 0:
        tail = (proc.stderr or "").strip()[-400:]
        raise GeneratorError(f"generator exited {proc.returncode}: {tail}")
    try:
        result = json.loads(proc.stdout)
    except (json.JSONDecodeError, TypeError) as exc:
        raise GeneratorError("generator output is not JSON") from exc
    if not isinstance(result, dict):
        raise GeneratorError("generator output is not a JSON object")
    return result


def publish_day(
    candidate: Candidate,
    *,
    now: datetime,
    store: ObjectStore | None,
    runner: Callable[..., Any] = subprocess.run,
) -> str:
    """Generates and, when it is new and safe, writes one day. Returns the outcome label."""
    result = run_generator(
        {"day": candidate.day, "cycleDate": candidate.run[:10], "cycleRun": candidate.run},
        runner,
    )
    if not is_run_complete(result):
        return "not_ready"
    validate_result(result)
    body = encode_object(build_object(result, candidate.day, now))
    if store is None:
        return "dry_run"

    key = object_key(candidate.day)
    stored = store.stored_run(key)
    run = result["run"]
    if stored == run:
        return "unchanged"
    if stored is not None and run < stored:
        return "older"
    check_prefix_cap(store)
    store.put_json(key, body, run)
    return "written"


def publish(
    now: datetime,
    store: ObjectStore | None,
    runner: Callable[..., Any] = subprocess.run,
    log: Callable[[str], None] = print,
) -> int:
    """Publishes every supported day. Returns 1 when any day failed, so the workflow run shows as failed."""
    failures = 0
    for candidate in candidate_runs(now):
        try:
            outcome = publish_day(candidate, now=now, store=store, runner=runner)
            log(f"[tstm-publish] day {candidate.day} run {candidate.run}: {outcome}")
        except Exception as exc:  # Each day is independent; the other day still publishes.
            failures += 1
            log(f"[tstm-publish] day {candidate.day} run {candidate.run} failed: {type(exc).__name__}: {exc}")
    return 1 if failures else 0


class R2Store:
    """Cloudflare R2 through its S3-compatible API. Only overwrites and reads; it never deletes."""

    def __init__(self, client: Any, bucket: str):
        self.client = client
        self.bucket = bucket

    def stored_run(self, key: str) -> str | None:
        try:
            head = self.client.head_object(Bucket=self.bucket, Key=key)
        except Exception as exc:
            if _error_code(exc) in MISSING_OBJECT_CODES:
                return None
            raise
        return (head.get("Metadata") or {}).get("run")

    def list_keys(self, prefix: str, limit: int) -> list[str]:
        response = self.client.list_objects_v2(Bucket=self.bucket, Prefix=prefix, MaxKeys=limit)
        return [item["Key"] for item in response.get("Contents", [])]

    def put_json(self, key: str, body: bytes, run: str) -> None:
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=body,
            ContentType="application/json",
            Metadata={"run": run},
        )


def _error_code(exc: Exception) -> str | None:
    response = getattr(exc, "response", None)
    if not isinstance(response, dict):
        return None
    code = (response.get("Error") or {}).get("Code")
    return str(code) if code is not None else None


def build_r2_store(env: dict[str, str]) -> R2Store | None:
    names = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "TSTM_R2_BUCKET")
    missing = [name for name in names if not env.get(name, "").strip()]
    if missing:
        print(f"Missing R2 configuration: {', '.join(missing)}", file=sys.stderr)
        return None
    import boto3  # Imported lazily so the tests and dry runs do not need boto3.

    client = boto3.client(
        "s3",
        endpoint_url=f"https://{env['R2_ACCOUNT_ID'].strip()}.r2.cloudflarestorage.com",
        aws_access_key_id=env["R2_ACCESS_KEY_ID"].strip(),
        aws_secret_access_key=env["R2_SECRET_ACCESS_KEY"].strip(),
        region_name="auto",
    )
    return R2Store(client, env["TSTM_R2_BUCKET"].strip())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Publish Auto-TSTM guidance to R2.")
    parser.add_argument("--dry-run", action="store_true", help="Generate and validate without any R2 access.")
    args = parser.parse_args(argv)

    store: ObjectStore | None = None
    if not args.dry_run:
        store = build_r2_store(dict(os.environ))
        if store is None:
            return 2
    return publish(datetime.now(timezone.utc), store)


if __name__ == "__main__":
    raise SystemExit(main())
