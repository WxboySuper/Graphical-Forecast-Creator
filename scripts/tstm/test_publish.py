"""Tests for the Auto-TSTM R2 publisher. No network, no R2, no generator run."""

from __future__ import annotations

import json
import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest import mock

import publish

NOW = datetime(2026, 6, 15, 15, 0, tzinfo=timezone.utc)


def complete_result(run: str = "2026-06-15T12:00:00Z", features: int = 1) -> dict:
    return {
        "run": run,
        "features": [{"type": "Feature", "properties": {"n": i}, "geometry": None} for i in range(features)],
        "effectiveStart": "2026-06-15T12:00:00Z",
        "effectiveEnd": "2026-06-16T12:00:00Z",
        "forecastHours": [0, 12],
        "warnings": [],
        "thresholds": {"calibratedThunderCoreProbability": 0.30},
        "sources": {"refs": "spc_post"},
        "generatedAt": "2026-06-15T14:30:00Z",
        "domain": "conus",
    }


def runner_returning(result: dict | None = None, *, returncode: int = 0, stdout: str | None = None):
    """A subprocess stand-in that answers the generator with a fixed payload."""
    calls: list[str] = []

    def run(args, **kwargs):
        calls.append(kwargs["input"])
        body = stdout if stdout is not None else json.dumps(result)
        return SimpleNamespace(returncode=returncode, stdout=body, stderr="boom" if returncode else "")

    run.calls = calls
    return run


class FakeStore:
    """Records every R2 call. It deliberately has no delete method: publishing must never delete."""

    def __init__(self, stored: dict[str, str] | None = None, prefix_keys: list[str] | None = None):
        self.stored = dict(stored or {})
        self.prefix_keys = prefix_keys
        self.puts: list[tuple[str, bytes, str]] = []
        self.lists = 0

    def stored_run(self, key):
        return self.stored.get(key)

    def list_keys(self, prefix, limit):
        self.lists += 1
        if self.prefix_keys is not None:
            return self.prefix_keys[:limit]
        return [key for key in self.stored][:limit]

    def put_json(self, key, body, run):
        self.puts.append((key, body, run))
        self.stored[key] = run


class CandidateRunTests(unittest.TestCase):
    """The same cycle answers as server/tstm-ingestion.test.js, which this publisher must match."""

    def cases(self, when: str):
        return {c.day: c.run for c in publish.candidate_runs(datetime.fromisoformat(when))}

    def test_after_noon_buffer_uses_same_day_12z_and_day1_12z(self):
        self.assertEqual(self.cases("2026-06-15T15:00:00+00:00"), {1: "2026-06-15T12:00:00Z", 2: "2026-06-15T12:00:00Z"})

    def test_after_midnight_buffer_uses_00z_and_previous_12z(self):
        self.assertEqual(self.cases("2026-06-15T05:00:00+00:00"), {1: "2026-06-15T00:00:00Z", 2: "2026-06-14T12:00:00Z"})

    def test_before_midnight_buffer_falls_back_to_previous_18z(self):
        self.assertEqual(self.cases("2026-06-15T00:30:00+00:00"), {1: "2026-06-14T18:00:00Z", 2: "2026-06-14T12:00:00Z"})

    def test_after_06z_buffer(self):
        self.assertEqual(self.cases("2026-06-15T09:00:00+00:00"), {1: "2026-06-15T06:00:00Z", 2: "2026-06-14T12:00:00Z"})

    def test_after_18z_buffer(self):
        self.assertEqual(self.cases("2026-06-15T21:00:00+00:00"), {1: "2026-06-15T18:00:00Z", 2: "2026-06-15T12:00:00Z"})


class PublishTests(unittest.TestCase):
    def test_writes_a_complete_result_to_a_stable_key_with_the_run_as_metadata(self):
        store = FakeStore()
        runner = runner_returning(complete_result())
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner)

        self.assertEqual(outcome, "written")
        self.assertEqual(len(store.puts), 1)
        key, body, run = store.puts[0]
        self.assertEqual(key, "tstm/v1/day1/full.json")
        self.assertEqual(run, "2026-06-15T12:00:00Z")
        obj = json.loads(body)
        self.assertEqual(obj["run"], run)
        self.assertEqual(obj["day"], 1)
        self.assertEqual(obj["period"], "full")
        self.assertTrue(obj["complete"])
        self.assertEqual(obj["ingestedAt"], "2026-06-15T15:00:00.000Z")
        self.assertNotIn(b"\n", body)  # compact, so the object stays small

    def test_asks_the_generator_for_the_candidate_cycle_in_ingestion_mode(self):
        runner = runner_returning(complete_result())
        publish.publish_day(publish.Candidate(2, "2026-06-14T12:00:00Z"), now=NOW, store=FakeStore(), runner=runner)
        payload = json.loads(runner.calls[0])
        self.assertEqual(payload, {"day": 2, "cycleDate": "2026-06-14", "cycleRun": "2026-06-14T12:00:00Z"})

    def test_an_incomplete_or_empty_result_writes_nothing(self):
        for result in (
            complete_result(features=0),
            {**complete_result(), "completeness": {"complete": False}},
        ):
            store = FakeStore({"tstm/v1/day1/full.json": "2026-06-15T06:00:00Z"})
            outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(result))
            self.assertEqual(outcome, "not_ready")
            self.assertEqual(store.puts, [])
            self.assertEqual(store.lists, 0)

    def test_an_identical_stored_run_is_not_rewritten(self):
        store = FakeStore({"tstm/v1/day1/full.json": "2026-06-15T12:00:00Z"})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "unchanged")
        self.assertEqual(store.puts, [])

    def test_an_older_run_never_replaces_a_newer_stored_run(self):
        store = FakeStore({"tstm/v1/day1/full.json": "2026-06-15T12:00:00Z"})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T06:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result("2026-06-15T06:00:00Z")))
        self.assertEqual(outcome, "older")
        self.assertEqual(store.puts, [])

    def test_a_newer_run_replaces_the_stored_one_in_place(self):
        store = FakeStore({"tstm/v1/day1/full.json": "2026-06-15T06:00:00Z"})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][0], "tstm/v1/day1/full.json")

    def test_dry_run_validates_and_touches_no_store(self):
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=None, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "dry_run")


class CapTests(unittest.TestCase):
    def test_refuses_an_object_larger_than_the_byte_cap_before_any_r2_call(self):
        store = FakeStore()
        big = complete_result(features=0)
        big["features"] = [{"type": "Feature", "properties": {"pad": "x" * 4096}, "geometry": None} for _ in range(300)]
        self.assertGreater(len(json.dumps(big)), publish.MAX_OBJECT_BYTES)
        with self.assertRaises(publish.CapError):
            publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(big))
        self.assertEqual(store.puts, [])
        self.assertEqual(store.lists, 0)

    def test_refuses_more_features_than_the_feature_cap(self):
        store = FakeStore()
        with self.assertRaises(publish.CapError):
            publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result(features=publish.MAX_FEATURES + 1)))
        self.assertEqual(store.puts, [])

    def test_refuses_to_write_when_the_prefix_already_holds_too_many_objects(self):
        extra = [f"tstm/v1/extra/{i}.json" for i in range(publish.MAX_PREFIX_OBJECTS + 1)]
        store = FakeStore(prefix_keys=extra)
        with self.assertRaises(publish.CapError):
            publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(store.puts, [])

    def test_the_object_cap_allows_exactly_the_cap(self):
        store = FakeStore(prefix_keys=[f"tstm/v1/k{i}.json" for i in range(publish.MAX_PREFIX_OBJECTS)])
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")


class FailureTests(unittest.TestCase):
    def test_a_failed_generator_leaves_the_last_good_object_and_deletes_nothing(self):
        store = FakeStore({"tstm/v1/day1/full.json": "2026-06-15T06:00:00Z", "tstm/v1/day2/full.json": "2026-06-14T12:00:00Z"})
        logs: list[str] = []
        status = publish.publish(NOW, store, runner=runner_returning(returncode=1), log=logs.append)
        self.assertEqual(status, 1)
        self.assertEqual(store.puts, [])
        self.assertFalse(hasattr(store, "delete"))
        self.assertEqual(store.stored["tstm/v1/day1/full.json"], "2026-06-15T06:00:00Z")
        self.assertEqual(sum("failed" in line for line in logs), 2)

    def test_one_failing_day_does_not_stop_the_other_day(self):
        store = FakeStore()
        calls = {"n": 0}

        def flaky(args, **kwargs):
            calls["n"] += 1
            if json.loads(kwargs["input"])["day"] == 1:
                return SimpleNamespace(returncode=1, stdout="", stderr="NOAA unreachable")
            return SimpleNamespace(returncode=0, stdout=json.dumps(complete_result("2026-06-14T12:00:00Z")), stderr="")

        status = publish.publish(NOW, store, runner=flaky, log=lambda _line: None)
        self.assertEqual(status, 1)
        self.assertEqual(calls["n"], 2)
        self.assertEqual([put[0] for put in store.puts], ["tstm/v1/day2/full.json"])

    def test_not_ready_is_not_a_failure(self):
        store = FakeStore()
        status = publish.publish(NOW, store, runner=runner_returning(complete_result(features=0)), log=lambda _line: None)
        self.assertEqual(status, 0)
        self.assertEqual(store.puts, [])

    def test_non_json_generator_output_is_a_generator_error(self):
        with self.assertRaises(publish.GeneratorError):
            publish.run_generator({"day": 1}, runner_returning(stdout="not json"))

    def test_a_result_without_a_run_is_rejected(self):
        result = complete_result()
        del result["run"]
        with self.assertRaises(publish.GeneratorError):
            publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=FakeStore(), runner=runner_returning(result))


class R2StoreTests(unittest.TestCase):
    class ClientError(Exception):
        def __init__(self, code):
            super().__init__(code)
            self.response = {"Error": {"Code": code}}

    class FakeClient:
        def __init__(self, error=None):
            self.error = error
            self.puts = []

        def head_object(self, **kwargs):
            if self.error:
                raise self.error
            return {"Metadata": {"run": "2026-06-15T12:00:00Z"}}

        def list_objects_v2(self, **kwargs):
            return {"Contents": [{"Key": "tstm/v1/day1/full.json"}]}

        def put_object(self, **kwargs):
            self.puts.append(kwargs)

    def test_a_missing_object_has_no_stored_run(self):
        store = publish.R2Store(self.FakeClient(self.ClientError("404")), "bucket")
        self.assertIsNone(store.stored_run("tstm/v1/day1/full.json"))

    def test_other_head_errors_are_raised_not_hidden(self):
        store = publish.R2Store(self.FakeClient(self.ClientError("AccessDenied")), "bucket")
        with self.assertRaises(self.ClientError):
            store.stored_run("tstm/v1/day1/full.json")

    def test_put_sends_the_run_as_metadata_and_never_deletes(self):
        client = self.FakeClient()
        store = publish.R2Store(client, "bucket")
        store.put_json("tstm/v1/day1/full.json", b"{}", "2026-06-15T12:00:00Z")
        self.assertEqual(client.puts[0]["Metadata"], {"run": "2026-06-15T12:00:00Z"})
        self.assertEqual(client.puts[0]["ContentType"], "application/json")
        self.assertFalse(hasattr(store, "delete_object"))


class MainTests(unittest.TestCase):
    def test_missing_r2_configuration_is_reported_and_builds_no_store(self):
        self.assertIsNone(publish.build_r2_store({}))

    def test_main_without_r2_configuration_exits_2(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(publish.main([]), 2)

    def test_dry_run_needs_no_configuration_and_writes_nothing(self):
        with mock.patch.dict(os.environ, {}, clear=True), \
                mock.patch.object(publish, "run_generator", lambda payload, runner=None: complete_result()):
            self.assertEqual(publish.main(["--dry-run"]), 0)


if __name__ == "__main__":
    unittest.main()
