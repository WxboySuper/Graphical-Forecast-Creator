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
- An identical run and period is not rewritten. An older run never replaces a newer stored run.
  The same run may be upgraded from a fallback period (4hr or 1hr) to full, but never downgraded.
  One exception: a stored object whose valid window end does not match the convective day for
  its run is provably wrong, so a corrected result replaces it even for the same run (or an
  older candidate run). Objects written before window ends were recorded in metadata are
  rewritten once on the next same-run publish so the metadata exists.
- The caps are constants, not settings, so a bad generator result cannot grow storage.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import re
import subprocess
import sys
import threading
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
# A real generation takes seconds (measured 3-11 s). The limit bounds a hung child, and it must keep the
# job inside tstm-ingest.yml's timeout-minutes; a test checks the two against each other.
GENERATOR_TIMEOUT_SECONDS = 300
STDERR_TAIL_BYTES = 4000

KEY_PREFIX = "tstm/v1/"
# Hard caps. One object per day is written, so the prefix holds at most two live objects. The object
# cap refuses to publish if anything else has appeared under the prefix. Keep these in step with
# cloudflare/tstm-worker.mjs, which refuses to serve an object larger than MAX_OBJECT_BYTES.
MAX_OBJECT_BYTES = 1024 * 1024
MAX_FEATURES = 2000
MAX_PREFIX_OBJECTS = 8
# The generator prints one JSON object. Output past this is a fault, and the child is stopped.
MAX_GENERATOR_STDOUT_BYTES = 4 * MAX_OBJECT_BYTES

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


@dataclass(frozen=True)
class GeneratorOutput:
    returncode: int
    stdout: bytes
    stderr_tail: str


class ObjectStore(Protocol):
    def stored_state(self, key: str) -> tuple[str, str | None, str | None, str | None] | None: ...
    def list_keys(self, prefix: str, limit: int) -> list[str]: ...
    def put_json(self, key: str, body: bytes, run: str, period: str, effective_end: str | None = None, cycle_date: str | None = None) -> None: ...


def format_run(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def _floor_to_refs_cycle(moment: datetime) -> datetime:
    hour = moment.hour - moment.hour % REFS_CYCLE_HOURS
    return moment.replace(hour=hour, minute=0, second=0, microsecond=0)


def _latest_refs_12z(moment: datetime) -> datetime:
    noon = moment.replace(hour=12, minute=0, second=0, microsecond=0)
    return noon if moment >= noon else noon - timedelta(days=1)


def _parse_run(run: str) -> datetime | None:
    try:
        return datetime.strptime(run, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def convective_anchor_date(run: str) -> str | None:
    """Date of the 12Z that started the convective day containing ``run``.

    A convective day runs 12Z to 12Z, so runs before noon (00Z and 06Z) belong to the
    previous calendar date's convective day. The generator anchors Day 1's end and
    Day 2's start on this date, so callers must pass it as ``cycleDate`` instead of the
    run's own UTC date. Returns None for a run string that does not parse.
    """
    moment = _parse_run(run)
    if moment is None:
        return None
    if moment.hour < 12:
        moment -= timedelta(days=1)
    return moment.strftime("%Y-%m-%d")


def cycle_date_for_run(run: str) -> str:
    """The ``cycleDate`` to send the generator for ``run``. Falls back to the run's date."""
    anchor = convective_anchor_date(run)
    return anchor if anchor is not None else run[:10]


def expected_effective_end(day: int, run: str) -> str | None:
    """The valid window end the generator must produce for ``day`` from ``run``.

    Day 1 ends at the 12Z that ends its convective day; Day 2 ends one day later.
    Returns None when ``run`` does not parse.
    """
    anchor = convective_anchor_date(run)
    if anchor is None:
        return None
    anchor_moment = datetime.strptime(anchor, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    end = (anchor_moment + timedelta(days=day)).replace(hour=12, minute=0, second=0, microsecond=0)
    return format_run(end)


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


def source_period(result: dict[str, Any]) -> str:
    """The SPC period the generator actually used (full, 4hr or 1hr), or 'unknown' when it does not say."""
    sources = result.get("sources")
    calibrated = sources.get("calibratedThunder") if isinstance(sources, dict) else None
    period = calibrated.get("period") if isinstance(calibrated, dict) else None
    return period if isinstance(period, str) and period else "unknown"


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


def check_prefix_cap(store: ObjectStore, key: str) -> None:
    """Refuses a write that would leave the prefix above the cap. Overwriting an existing key does not add one."""
    keys = store.list_keys(KEY_PREFIX, MAX_PREFIX_OBJECTS + 1)
    projected = len(keys) + (0 if key in keys else 1)
    if projected > MAX_PREFIX_OBJECTS:
        raise CapError(f"writing {key} would leave {KEY_PREFIX} with {projected} objects (cap {MAX_PREFIX_OBJECTS})")


def _drain_stdout(stream: Any, proc: subprocess.Popen, state: dict[str, Any]) -> None:
    """Reads the child's stdout to the end. Past the limit it stops the child and keeps no more bytes."""
    data = bytearray()
    for chunk in iter(lambda: stream.read(65536), b""):
        if state["overflow"]:
            continue
        data.extend(chunk)
        if len(data) > MAX_GENERATOR_STDOUT_BYTES:
            state["overflow"] = True
            data = bytearray()
            proc.kill()
    state["stdout"] = bytes(data)


def _drain_stderr(stream: Any, state: dict[str, Any]) -> None:
    """Keeps only the last STDERR_TAIL_BYTES of the child's stderr, so a chatty child cannot grow memory."""
    tail = b""
    for chunk in iter(lambda: stream.read(4096), b""):
        tail = (tail + chunk)[-STDERR_TAIL_BYTES:]
    state["tail"] = tail


def capture_generator(args: list[str], payload: str, timeout: float) -> GeneratorOutput:
    """Runs the generator with bounded output. Both pipes are drained on threads so the timeout always applies."""
    proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    out: dict[str, Any] = {"overflow": False, "stdout": b""}
    err: dict[str, Any] = {"tail": b""}
    readers = [
        threading.Thread(target=_drain_stdout, args=(proc.stdout, proc, out), daemon=True),
        threading.Thread(target=_drain_stderr, args=(proc.stderr, err), daemon=True),
    ]
    for reader in readers:
        reader.start()
    try:
        with contextlib.suppress(BrokenPipeError):  # The child may exit before reading its input.
            proc.stdin.write(payload.encode("utf-8"))
        with contextlib.suppress(BrokenPipeError):
            proc.stdin.close()
        returncode = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        proc.kill()
        proc.wait()
        raise GeneratorError("generator timed out") from exc
    finally:
        for reader in readers:
            reader.join(timeout=10)
        proc.stdout.close()
        proc.stderr.close()
    if out["overflow"]:
        raise GeneratorError(f"generator output exceeds {MAX_GENERATOR_STDOUT_BYTES} bytes")
    return GeneratorOutput(returncode, out["stdout"], err["tail"].decode("utf-8", "replace"))


def run_generator(
    payload: dict[str, Any],
    runner: Callable[[list[str], str, float], GeneratorOutput] = capture_generator,
) -> dict[str, Any]:
    """Runs generate_tstm.py the way the VPS server does: payload on stdin, one JSON object on stdout."""
    output = runner(
        [sys.executable, str(GENERATOR), "--ingestion-mode"],
        json.dumps(payload),
        GENERATOR_TIMEOUT_SECONDS,
    )
    if output.returncode != 0:
        raise GeneratorError(f"generator exited {output.returncode}: {output.stderr_tail[-400:].strip()}")
    try:
        result = json.loads(output.stdout.decode("utf-8"))
    except ValueError as exc:  # JSONDecodeError and UnicodeDecodeError both derive from ValueError.
        raise GeneratorError("generator output is not JSON") from exc
    if not isinstance(result, dict):
        raise GeneratorError("generator output is not a JSON object")
    return result


def _unpack_stored_state(
    state: tuple[str, str | None, str | None, str | None] | tuple[str, str | None] | tuple[str, str | None, str | None],
) -> tuple[str, str | None, str | None, str | None]:
    """Normalizes stored_state results of any length to (run, period, effective_end, cycle_date)."""
    run = state[0]
    period = state[1] if len(state) > 1 else None
    effective_end = state[2] if len(state) > 2 else None
    cycle_date = state[3] if len(state) > 3 else None
    return run, period, effective_end, cycle_date


def _stored_window_end(day: int, stored_run: str, stored_cycle: str | None) -> str | None:
    """The window end a stored object should have, from its recorded anchor date when present."""
    if stored_cycle:
        try:
            anchor = datetime.strptime(stored_cycle, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            return expected_effective_end(day, stored_run)
        return format_run((anchor + timedelta(days=day)).replace(hour=12, minute=0, second=0, microsecond=0))
    return expected_effective_end(day, stored_run)


def publish_day(
    candidate: Candidate,
    *,
    now: datetime,
    store: ObjectStore | None,
    runner: Callable[[list[str], str, float], GeneratorOutput] = capture_generator,
) -> str:
    """Generates and, when it is new and safe, writes one day. Returns the outcome label."""
    result = run_generator(
        {"day": candidate.day, "cycleDate": cycle_date_for_run(candidate.run), "cycleRun": candidate.run},
        runner,
    )
    if not is_run_complete(result):
        return "not_ready"
    validate_result(result)
    if result["effectiveEnd"] != expected_effective_end(candidate.day, candidate.run):
        # The generator anchored the window on the wrong convective day. Writing it would
        # store guidance for the wrong valid period, so treat it as not ready instead.
        return "not_ready"
    run = result["run"]
    period = source_period(result)
    body = encode_object(build_object(result, candidate.day, now))
    if store is None:
        return "dry_run"

    key = object_key(candidate.day)
    state = store.stored_state(key)
    if state is not None:
        stored_run, stored_period, stored_end, stored_cycle = _unpack_stored_state(state)
        expected_stored_end = _stored_window_end(candidate.day, stored_run, stored_cycle)
        stored_window_wrong = stored_end is None or stored_end != expected_stored_end
        upgrades = period == PERIOD and stored_period != PERIOD
        if run < stored_run:
            # An older candidate only replaces a newer stored object when the stored
            # window is provably wrong for its own recorded anchor. Unknown legacy
            # windows (no recorded end) never let an older run overwrite a newer one.
            if stored_end is None or expected_stored_end is None or stored_end == expected_stored_end:
                return "older"
        elif run == stored_run and not upgrades and not stored_window_wrong:
            return "unchanged"
    check_prefix_cap(store, key)
    store.put_json(key, body, run, period, result["effectiveEnd"], cycle_date_for_run(candidate.run))
    return "written"


def publish(
    now: datetime,
    store: ObjectStore | None,
    runner: Callable[[list[str], str, float], GeneratorOutput] = capture_generator,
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

    def stored_state(self, key: str) -> tuple[str, str | None] | None:
        try:
            head = self.client.head_object(Bucket=self.bucket, Key=key)
        except Exception as exc:
            if _error_code(exc) in MISSING_OBJECT_CODES:
                return None
            raise
        metadata = head.get("Metadata") or {}
        run = metadata.get("run")
        if not run:
            return None
        # S3 user metadata keys come back lowercased, so read both spellings.
        effective_end = metadata.get("effectiveEnd") or metadata.get("effectiveend")
        cycle_date = metadata.get("cycle") or metadata.get("cycleDate") or metadata.get("cycledate")
        return run, metadata.get("period"), effective_end, cycle_date

    def list_keys(self, prefix: str, limit: int) -> list[str]:
        response = self.client.list_objects_v2(Bucket=self.bucket, Prefix=prefix, MaxKeys=limit)
        return [item["Key"] for item in response.get("Contents", [])]

    def put_json(self, key: str, body: bytes, run: str, period: str, effective_end: str | None = None, cycle_date: str | None = None) -> None:
        metadata = {"run": run, "period": period}
        if effective_end:
            metadata["effectiveend"] = effective_end
        if cycle_date:
            metadata["cycle"] = cycle_date
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=body,
            ContentType="application/json",
            Metadata=metadata,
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
