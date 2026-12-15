"""Tests for the Auto-TSTM R2 publisher. No network, no R2, no generator run."""

from __future__ import annotations

import json
import os
import re
import sys
import unittest
from datetime import datetime, timezone
from unittest import mock

import publish

NOW = datetime(2026, 6, 15, 15, 0, tzinfo=timezone.utc)
KEY1 = "tstm/v1/day1/full.json"
KEY2 = "tstm/v1/day2/full.json"


def complete_result(run: str = "2026-06-15T12:00:00Z", features: int = 1, period: str = "full", effective_end: str = "2026-06-16T12:00:00Z") -> dict:
    return {
        "run": run,
        "features": [{"type": "Feature", "properties": {"n": i}, "geometry": None} for i in range(features)],
        "effectiveStart": "2026-06-15T12:00:00Z",
        "effectiveEnd": effective_end,
        "forecastHours": [0, 12],
        "warnings": [],
        "thresholds": {"calibratedThunderCoreProbability": 0.30},
        "sources": {"calibratedThunder": {"period": period, "run": run}},
        "generatedAt": "2026-06-15T14:30:00Z",
        "domain": "conus",
    }


EMPTY_COMPLETE = {"complete": True, "checkedHours": [0], "matchedHours": [0], "missingHours": []}


def runner_returning(result: dict | None = None, *, returncode: int = 0, stdout: str | None = None):
    """A generator stand-in: answers with a fixed payload and records each stdin payload it received."""
    calls: list[str] = []

    def run(args, payload, timeout):
        calls.append(payload)
        body = stdout if stdout is not None else json.dumps(result)
        return publish.GeneratorOutput(returncode, body.encode("utf-8"), "boom" if returncode else "")

    run.calls = calls
    return run


class FakeStore:
    """Records every R2 call. It deliberately has no delete method: publishing must never delete.

    `stored` maps a key to (run, period) or (run, period, effective_end). A bare run
    string, or a tuple with no effective end, means a correct full-period object whose
    window end is the expected convective end for that run. Pass an explicit wrong
    effective_end to model the pre-fix stored Day 1 object, or (run, period, None) for
    a legacy object with no recorded window end.
    """

    def __init__(self, stored: dict | None = None, prefix_keys: list[str] | None = None):
        self.stored: dict[str, tuple] = {}
        for key, value in (stored or {}).items():
            self.stored[key] = self._normalized(key, value)
        self.prefix_keys = prefix_keys
        self.puts: list[tuple] = []
        self.lists = 0

    @staticmethod
    def _normalized(key, value):
        if not isinstance(value, tuple):
            value = (value, "full")
        run, period = value[0], value[1] if len(value) > 1 else "full"
        day = 1 if "day1" in key else 2
        effective_end = value[2] if len(value) > 2 else publish.expected_effective_end(day, run)
        return run, period, effective_end

    def stored_state(self, key):
        return self.stored.get(key)

    def list_keys(self, prefix, limit):
        self.lists += 1
        keys = self.prefix_keys if self.prefix_keys is not None else list(self.stored)
        return keys[:limit]

    def put_json(self, key, body, metadata):
        self.puts.append((key, body, metadata))
        self.stored[key] = (metadata["run"], metadata["period"], metadata.get("effectiveend"))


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


class ConvectiveAnchorTests(unittest.TestCase):
    """A convective day runs 12Z to 12Z, so 00Z and 06Z runs anchor on the previous date."""

    def test_all_four_day1_cycles_anchor_on_the_containing_convective_day(self):
        cases = [
            ("2026-06-15T00:00:00Z", "2026-06-14", "2026-06-15T12:00:00Z"),
            ("2026-06-15T06:00:00Z", "2026-06-14", "2026-06-15T12:00:00Z"),
            ("2026-06-15T12:00:00Z", "2026-06-15", "2026-06-16T12:00:00Z"),
            ("2026-06-15T18:00:00Z", "2026-06-15", "2026-06-16T12:00:00Z"),
        ]
        for run, cycle_date, end in cases:
            with self.subTest(run=run):
                self.assertEqual(publish.cycle_date_for_run(run), cycle_date)
                self.assertEqual(publish.expected_effective_end(1, run), end)

    def test_day2_noon_anchor_is_unchanged(self):
        self.assertEqual(publish.cycle_date_for_run("2026-06-14T12:00:00Z"), "2026-06-14")
        self.assertEqual(publish.expected_effective_end(2, "2026-06-14T12:00:00Z"), "2026-06-16T12:00:00Z")

    def test_day1_and_day2_windows_are_consecutive_for_every_candidate_pair(self):
        from datetime import timedelta

        for when in (
            "2026-06-15T00:30:00+00:00",
            "2026-06-15T05:00:00+00:00",
            "2026-06-15T09:00:00+00:00",
            "2026-06-15T15:00:00+00:00",
            "2026-06-15T21:00:00+00:00",
        ):
            with self.subTest(when=when):
                runs = {c.day: c.run for c in publish.candidate_runs(datetime.fromisoformat(when))}
                day1_end = datetime.strptime(publish.expected_effective_end(1, runs[1]), "%Y-%m-%dT%H:%M:%SZ")
                day2_end = datetime.strptime(publish.expected_effective_end(2, runs[2]), "%Y-%m-%dT%H:%M:%SZ")
                self.assertEqual(day2_end - timedelta(days=1), day1_end)

    def test_publish_day_sends_previous_date_for_00z_and_06z_day1(self):
        for run in ("2026-06-15T00:00:00Z", "2026-06-15T06:00:00Z"):
            with self.subTest(run=run):
                runner = runner_returning(complete_result(run, effective_end="2026-06-15T12:00:00Z"))
                outcome = publish.publish_day(publish.Candidate(1, run), now=NOW, store=FakeStore(), runner=runner)
                self.assertEqual(outcome, "written")
                payload = json.loads(runner.calls[0])
                self.assertEqual(payload, {"day": 1, "cycleDate": "2026-06-14", "cycleRun": run})

    def test_publish_day_sends_run_date_for_12z_and_18z_day1(self):
        for run in ("2026-06-15T12:00:00Z", "2026-06-15T18:00:00Z"):
            with self.subTest(run=run):
                runner = runner_returning(complete_result(run))
                outcome = publish.publish_day(publish.Candidate(1, run), now=NOW, store=FakeStore(), runner=runner)
                self.assertEqual(outcome, "written")
                payload = json.loads(runner.calls[0])
                self.assertEqual(payload, {"day": 1, "cycleDate": "2026-06-15", "cycleRun": run})


class PublishTests(unittest.TestCase):
    def test_writes_a_complete_result_to_a_stable_key_with_run_and_period_as_metadata(self):
        store = FakeStore()
        runner = runner_returning(complete_result())
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner)

        self.assertEqual(outcome, "written")
        self.assertEqual(len(store.puts), 1)
        key, body, metadata = store.puts[0]
        run = "2026-06-15T12:00:00Z"
        self.assertEqual(key, KEY1)
        self.assertEqual(metadata, {"run": run, "period": "full", "effectiveend": "2026-06-16T12:00:00Z"})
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
            store = FakeStore({KEY1: "2026-06-15T06:00:00Z"})
            outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(result))
            self.assertEqual(outcome, "not_ready")
            self.assertEqual(store.puts, [])
            self.assertEqual(store.lists, 0)

    def test_a_complete_empty_result_publishes_an_empty_outlook(self):
        # No region reached the threshold, but every checked hour loaded.
        # This replaces the previous day's stored polygons instead of leaving them in place.
        store = FakeStore()
        result = {**complete_result(features=0), "completeness": EMPTY_COMPLETE}
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store,
            runner=runner_returning(result),
        )
        self.assertEqual(outcome, "written")
        self.assertEqual(len(store.puts), 1)
        key, body, metadata = store.puts[0]
        self.assertEqual(key, KEY1)
        self.assertEqual(metadata, {"run": "2026-06-15T12:00:00Z", "period": "full", "effectiveend": "2026-06-16T12:00:00Z"})
        obj = json.loads(body)
        self.assertEqual(obj["features"], [])
        self.assertTrue(obj["complete"])
        self.assertEqual(obj["effectiveStart"], "2026-06-15T12:00:00Z")
        self.assertEqual(obj["effectiveEnd"], "2026-06-16T12:00:00Z")

    def test_a_complete_empty_day2_result_publishes_an_empty_outlook(self):
        result = {**complete_result(features=0, effective_end="2026-06-17T12:00:00Z"), "completeness": EMPTY_COMPLETE}
        result["effectiveStart"] = "2026-06-16T12:00:00Z"
        store = FakeStore()
        outcome = publish.publish_day(
            publish.Candidate(2, "2026-06-15T12:00:00Z"), now=NOW, store=store,
            runner=runner_returning(result),
        )
        self.assertEqual(outcome, "written")
        key, body, metadata = store.puts[0]
        self.assertEqual(key, KEY2)
        self.assertEqual(metadata["effectiveend"], "2026-06-17T12:00:00Z")
        obj = json.loads(body)
        self.assertEqual(obj["day"], 2)
        self.assertEqual(obj["features"], [])
        self.assertEqual(obj["effectiveStart"], "2026-06-16T12:00:00Z")
        self.assertEqual(obj["effectiveEnd"], "2026-06-17T12:00:00Z")

    def test_an_empty_result_with_missing_hours_writes_nothing(self):
        # Missing source hours are not a thunder-free forecast, even when the
        # completeness flag itself does not say so. The last good object stays.
        for completeness in (
            {"complete": False, "checkedHours": [0, 24], "matchedHours": [0], "missingHours": [24]},
            {"complete": True, "checkedHours": [0, 24], "matchedHours": [0], "missingHours": [24]},
            {"complete": True, "checkedHours": [], "matchedHours": [], "missingHours": []},
        ):
            with self.subTest(completeness=completeness):
                store = FakeStore({KEY1: "2026-06-15T06:00:00Z"})
                result = {**complete_result(features=0), "completeness": completeness}
                outcome = publish.publish_day(
                    publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store,
                    runner=runner_returning(result),
                )
                self.assertEqual(outcome, "not_ready")
                self.assertEqual(store.puts, [])
                self.assertEqual(store.lists, 0)

    def test_an_empty_fallback_result_writes_nothing(self):
        # A clear 4hr or 1hr fallback checked only the final hours. It cannot
        # prove the whole valid window is thunder-free, so the stored outlook
        # stays until a full frame arrives.
        for period in ("4hr", "1hr"):
            with self.subTest(period=period):
                store = FakeStore({KEY1: "2026-06-15T06:00:00Z"})
                result = {**complete_result(features=0, period=period), "completeness": EMPTY_COMPLETE}
                outcome = publish.publish_day(
                    publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store,
                    runner=runner_returning(result),
                )
                self.assertEqual(outcome, "not_ready")
                self.assertEqual(store.puts, [])

    def test_a_complete_empty_result_with_the_wrong_window_end_is_not_written(self):
        store = FakeStore()
        result = {**complete_result(features=0, effective_end="2026-06-17T12:00:00Z"), "completeness": EMPTY_COMPLETE}
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store,
            runner=runner_returning(result),
        )
        self.assertEqual(outcome, "not_ready")
        self.assertEqual(store.puts, [])

    def test_a_stored_empty_day_is_not_rewritten_on_the_next_run(self):
        store = FakeStore()
        candidate = publish.Candidate(1, "2026-06-15T12:00:00Z")
        runner = runner_returning({**complete_result(features=0), "completeness": EMPTY_COMPLETE})
        self.assertEqual(publish.publish_day(candidate, now=NOW, store=store, runner=runner), "written")
        self.assertEqual(publish.publish_day(candidate, now=NOW, store=store, runner=runner), "unchanged")
        self.assertEqual(len(store.puts), 1)

    def test_an_identical_stored_run_and_period_is_not_rewritten(self):
        store = FakeStore({KEY1: "2026-06-15T12:00:00Z"})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "unchanged")
        self.assertEqual(store.puts, [])

    def test_an_older_run_never_replaces_a_newer_stored_run(self):
        store = FakeStore({KEY1: "2026-06-15T12:00:00Z"})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T06:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result("2026-06-15T06:00:00Z", effective_end="2026-06-15T12:00:00Z")))
        self.assertEqual(outcome, "older")
        self.assertEqual(store.puts, [])

    def test_same_run_with_a_wrong_stored_window_is_rewritten(self):
        # The pre-fix stored Day 1 object: run 00Z with a window ending a day too late.
        store = FakeStore({KEY1: ("2026-06-15T00:00:00Z", "full", "2026-06-16T12:00:00Z")})
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T00:00:00Z"), now=NOW, store=store,
            runner=runner_returning(complete_result("2026-06-15T00:00:00Z", effective_end="2026-06-15T12:00:00Z")),
        )
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][2], {"run": "2026-06-15T00:00:00Z", "period": "full", "effectiveend": "2026-06-15T12:00:00Z"})

    def test_same_run_with_a_newer_window_replaces_the_stored_one_at_noon(self):
        # Stored at the 09Z publish from the 06Z source run, valid to Jun 15 12Z. At the
        # 14Z publish the 12Z run has not posted, so the generator reuses the same 06Z
        # source run for the next Day 1 window ending Jun 16 12Z. The source run is
        # unchanged, but the window has rolled over past noon and must replace the
        # stored object instead of leaving guidance that has already ended.
        store = FakeStore({KEY1: ("2026-06-15T06:00:00Z", "full", "2026-06-15T12:00:00Z")})
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store,
            runner=runner_returning(complete_result("2026-06-15T06:00:00Z", effective_end="2026-06-16T12:00:00Z")),
        )
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][2], {"run": "2026-06-15T06:00:00Z", "period": "full", "effectiveend": "2026-06-16T12:00:00Z"})

    def test_same_run_with_a_correct_stored_window_is_not_rewritten(self):
        store = FakeStore({KEY1: ("2026-06-15T12:00:00Z", "full", "2026-06-16T12:00:00Z")})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "unchanged")
        self.assertEqual(store.puts, [])

    def test_a_legacy_object_without_recorded_window_is_rewritten_for_the_same_run(self):
        store = FakeStore({KEY1: ("2026-06-15T12:00:00Z", "full", None)})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][2]["effectiveend"], "2026-06-16T12:00:00Z")

    def test_an_older_candidate_replaces_a_provably_wrong_newer_stored_window(self):
        # Stored 06Z object carries the pre-fix window (ends Jun 16 instead of Jun 15 12Z).
        store = FakeStore({KEY1: ("2026-06-15T06:00:00Z", "full", "2026-06-16T12:00:00Z")})
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T00:00:00Z"), now=NOW, store=store,
            runner=runner_returning(complete_result("2026-06-15T00:00:00Z", effective_end="2026-06-15T12:00:00Z")),
        )
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][2]["run"], "2026-06-15T00:00:00Z")

    def test_an_older_candidate_never_replaces_a_correct_newer_stored_window(self):
        store = FakeStore({KEY1: ("2026-06-15T06:00:00Z", "full", "2026-06-15T12:00:00Z")})
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T00:00:00Z"), now=NOW, store=store,
            runner=runner_returning(complete_result("2026-06-15T00:00:00Z", effective_end="2026-06-15T12:00:00Z")),
        )
        self.assertEqual(outcome, "older")
        self.assertEqual(store.puts, [])

    def test_a_result_with_the_wrong_window_end_is_not_written(self):
        store = FakeStore()
        outcome = publish.publish_day(
            publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store,
            runner=runner_returning(complete_result(effective_end="2026-06-17T12:00:00Z")),
        )
        self.assertEqual(outcome, "not_ready")
        self.assertEqual(store.puts, [])

    def test_a_newer_run_replaces_the_stored_one_in_place(self):
        store = FakeStore({KEY1: "2026-06-15T06:00:00Z"})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][0], KEY1)

    def test_a_fallback_run_is_upgraded_to_full_once_full_guidance_posts(self):
        # SPC posts 'full' after the 4hr fallback for the same run: the upgrade must not be skipped.
        store = FakeStore({KEY1: ("2026-06-15T12:00:00Z", "4hr")})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")
        self.assertEqual(store.puts[0][2]["period"], "full")

    def test_a_legacy_object_without_a_period_is_upgraded_to_full_for_the_same_run(self):
        store = FakeStore({KEY1: ("2026-06-15T12:00:00Z", None)})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")

    def test_a_full_object_is_never_downgraded_to_a_fallback_for_the_same_run(self):
        store = FakeStore({KEY1: ("2026-06-15T12:00:00Z", "full")})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result(period="4hr")))
        self.assertEqual(outcome, "unchanged")
        self.assertEqual(store.puts, [])

    def test_a_fallback_over_a_fallback_for_the_same_run_is_not_rewritten(self):
        store = FakeStore({KEY1: ("2026-06-15T12:00:00Z", "1hr")})
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result(period="4hr")))
        self.assertEqual(outcome, "unchanged")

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

    def test_a_new_key_that_would_be_the_ninth_object_is_refused(self):
        # Eight other objects and no object at the destination key: the write would make nine.
        others = [f"tstm/v1/extra/{i}.json" for i in range(publish.MAX_PREFIX_OBJECTS)]
        store = FakeStore(prefix_keys=others)
        with self.assertRaises(publish.CapError):
            publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(store.puts, [])

    def test_overwriting_an_existing_key_at_the_cap_is_allowed(self):
        # Eight objects including the destination: the write replaces one and the count stays at the cap.
        keys = [KEY1] + [f"tstm/v1/extra/{i}.json" for i in range(publish.MAX_PREFIX_OBJECTS - 1)]
        store = FakeStore({KEY1: "2026-06-15T06:00:00Z"}, prefix_keys=keys)
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")

    def test_a_new_key_is_allowed_while_seven_others_leave_room(self):
        store = FakeStore(prefix_keys=[f"tstm/v1/extra/{i}.json" for i in range(publish.MAX_PREFIX_OBJECTS - 1)])
        outcome = publish.publish_day(publish.Candidate(1, "2026-06-15T12:00:00Z"), now=NOW, store=store, runner=runner_returning(complete_result()))
        self.assertEqual(outcome, "written")


class FailureTests(unittest.TestCase):
    def test_a_failed_generator_leaves_the_last_good_object_and_deletes_nothing(self):
        store = FakeStore({KEY1: "2026-06-15T06:00:00Z", KEY2: "2026-06-14T12:00:00Z"})
        logs: list[str] = []
        status = publish.publish(NOW, store, runner=runner_returning(returncode=1), log=logs.append)
        self.assertEqual(status, 1)
        self.assertEqual(store.puts, [])
        self.assertFalse(hasattr(store, "delete"))
        self.assertEqual(store.stored[KEY1][0], "2026-06-15T06:00:00Z")
        self.assertEqual(sum("failed" in line for line in logs), 2)

    def test_one_failing_day_does_not_stop_the_other_day(self):
        store = FakeStore()
        calls = {"n": 0}

        def flaky(args, payload, timeout):
            calls["n"] += 1
            if json.loads(payload)["day"] == 1:
                return publish.GeneratorOutput(1, b"", "NOAA unreachable")
            return publish.GeneratorOutput(0, json.dumps(complete_result("2026-06-15T12:00:00Z", effective_end="2026-06-17T12:00:00Z")).encode(), "")

        status = publish.publish(NOW, store, runner=flaky, log=lambda _line: None)
        self.assertEqual(status, 1)
        self.assertEqual(calls["n"], 2)
        self.assertEqual([put[0] for put in store.puts], [KEY2])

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


class BoundedGeneratorTests(unittest.TestCase):
    """Runs real child processes, so the bounded-output path is exercised for real."""

    def child(self, code: str):
        return [sys.executable, "-c", code]

    def test_stdout_past_the_limit_stops_the_child_and_is_refused(self):
        over = publish.MAX_GENERATOR_STDOUT_BYTES + 1024
        args = self.child(f"import sys; sys.stdout.write('x' * {over})")
        with self.assertRaises(publish.GeneratorError) as raised:
            publish.capture_generator(args, "{}", timeout=60)
        self.assertIn("exceeds", str(raised.exception))

    def test_a_small_output_is_captured_with_its_exit_code(self):
        args = self.child("import sys; sys.stdout.write('{\"run\": 1}'); sys.stderr.write('note')")
        output = publish.capture_generator(args, "{}", timeout=60)
        self.assertEqual(output.returncode, 0)
        self.assertEqual(output.stdout, b'{"run": 1}')
        self.assertEqual(output.stderr_tail, "note")

    def test_stderr_keeps_only_a_tail(self):
        args = self.child(f"import sys; sys.stderr.write('a' * {publish.STDERR_TAIL_BYTES * 3})")
        output = publish.capture_generator(args, "{}", timeout=60)
        self.assertEqual(len(output.stderr_tail), publish.STDERR_TAIL_BYTES)

    def test_a_child_past_the_timeout_is_stopped_and_reported(self):
        args = self.child("import time; time.sleep(60)")
        with self.assertRaises(publish.GeneratorError) as raised:
            publish.capture_generator(args, "{}", timeout=1)
        self.assertIn("timed out", str(raised.exception))


class R2StoreTests(unittest.TestCase):
    class ClientError(Exception):
        def __init__(self, code):
            super().__init__(code)
            self.response = {"Error": {"Code": code}}

    class FakeClient:
        def __init__(self, error=None, metadata=None):
            self.error = error
            self.metadata = metadata if metadata is not None else {"run": "2026-06-15T12:00:00Z", "period": "full"}
            self.puts = []

        def head_object(self, **kwargs):
            if self.error:
                raise self.error
            return {"Metadata": self.metadata}

        def list_objects_v2(self, **kwargs):
            return {"Contents": [{"Key": KEY1}]}

        def put_object(self, **kwargs):
            self.puts.append(kwargs)

    def test_a_missing_object_has_no_stored_state(self):
        store = publish.R2Store(self.FakeClient(self.ClientError("404")), "bucket")
        self.assertIsNone(store.stored_state(KEY1))

    def test_stored_state_reports_the_run_and_period(self):
        store = publish.R2Store(self.FakeClient(), "bucket")
        self.assertEqual(store.stored_state(KEY1), ("2026-06-15T12:00:00Z", "full", None))

    def test_stored_state_reports_the_recorded_window_end(self):
        client = self.FakeClient(metadata={"run": "2026-06-15T00:00:00Z", "period": "full", "effectiveend": "2026-06-15T12:00:00Z"})
        store = publish.R2Store(client, "bucket")
        self.assertEqual(store.stored_state(KEY1), ("2026-06-15T00:00:00Z", "full", "2026-06-15T12:00:00Z"))

    def test_an_object_without_a_run_is_treated_as_no_state(self):
        store = publish.R2Store(self.FakeClient(metadata={}), "bucket")
        self.assertIsNone(store.stored_state(KEY1))

    def test_other_head_errors_are_raised_not_hidden(self):
        store = publish.R2Store(self.FakeClient(self.ClientError("AccessDenied")), "bucket")
        with self.assertRaises(self.ClientError):
            store.stored_state(KEY1)

    def test_put_sends_the_run_and_period_as_metadata_and_never_deletes(self):
        client = self.FakeClient()
        store = publish.R2Store(client, "bucket")
        store.put_json(KEY1, b"{}", {"run": "2026-06-15T12:00:00Z", "period": "4hr", "effectiveend": "2026-06-16T12:00:00Z"})
        self.assertEqual(client.puts[0]["Metadata"], {"run": "2026-06-15T12:00:00Z", "period": "4hr", "effectiveend": "2026-06-16T12:00:00Z"})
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


class WorkflowBudgetTests(unittest.TestCase):
    """The job timeout must cover two worst-case generator runs plus the installs, or a hang cancels the job."""

    INSTALL_BUDGET_SECONDS = 15 * 60

    def test_the_job_timeout_covers_two_generator_timeouts_and_the_installs(self):
        workflow = (publish.REPO_ROOT / ".github" / "workflows" / "tstm-ingest.yml").read_text(encoding="utf-8")
        match = re.search(r"^\s*timeout-minutes:\s*(\d+)\s*$", workflow, re.MULTILINE)
        self.assertIsNotNone(match, "tstm-ingest.yml declares timeout-minutes")
        needed = 2 * publish.GENERATOR_TIMEOUT_SECONDS + self.INSTALL_BUDGET_SECONDS
        self.assertGreaterEqual(int(match.group(1)) * 60, needed)


if __name__ == "__main__":
    unittest.main()
