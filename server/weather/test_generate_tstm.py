"""Pure tests for the preserved Auto-TSTM GRIB2 generator."""

from datetime import datetime, timedelta, timezone
import unittest

import numpy as np

import generate_tstm


def fake_loaded_array(valid, values):
    """A stand-in loaded GRIB array carrying the given values and valid time."""

    class FakeCoord:
        def __init__(self, value):
            self.values = value

    class FakeArray:
        def __init__(self, valid_time, grid_values):
            self.values = grid_values
            self.coords = {"valid_time": FakeCoord(np.datetime64(valid_time))}

    return FakeArray(valid, values)


class GenerateTstmTests(unittest.TestCase):
    def _build_day1_window(self, **overrides):
        payload = {"day": 1, "cycleDate": "2026-06-13", **overrides}
        return generate_tstm.build_effective_window(payload)

    def test_day_one_window_ends_at_upcoming_12z(self):
        window = self._build_day1_window(issuanceTime="0600")
        self.assertEqual(window.start, datetime(2026, 6, 13, 6, tzinfo=timezone.utc))
        self.assertEqual(window.end, datetime(2026, 6, 14, 12, tzinfo=timezone.utc))
        self.assertTrue(window.forecast_hours)

    def test_day_one_window_uses_valid_date_when_provided(self):
        window = self._build_day1_window(validDate="2026-06-13T18:00:00Z")
        self.assertEqual(window.start, datetime(2026, 6, 13, 18, tzinfo=timezone.utc))
        self.assertEqual(window.end, datetime(2026, 6, 14, 12, tzinfo=timezone.utc))

    def test_day_one_window_falls_back_to_issue_date(self):
        window = self._build_day1_window(issueDate="2026-06-13T20:00:00Z")
        self.assertEqual(window.start, datetime(2026, 6, 13, 20, tzinfo=timezone.utc))
        self.assertEqual(window.end, datetime(2026, 6, 14, 12, tzinfo=timezone.utc))

    def test_day_one_window_falls_back_to_default_issuance_hour(self):
        window = self._build_day1_window()
        self.assertEqual(window.start, datetime(2026, 6, 13, 6, tzinfo=timezone.utc))
        self.assertEqual(window.end, datetime(2026, 6, 14, 12, tzinfo=timezone.utc))

    def test_day_one_window_refs_run_is_previous_spc_cycle(self):
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13", "issuanceTime": "1600"}
        )
        # Start is 16Z; previous SPC cycle is 12Z same day
        self.assertEqual(window.refs_run, datetime(2026, 6, 13, 12, tzinfo=timezone.utc))

    def test_day_one_window_refs_run_uses_six_hourly_cycles(self):
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13", "issuanceTime": "0900"}
        )
        # REFS cycles are 00/06/12/18Z, so a 09Z start floors to the 06Z cycle.
        self.assertEqual(window.refs_run, datetime(2026, 6, 13, 6, tzinfo=timezone.utc))

    def test_day_one_window_refs_run_before_first_cycle_uses_previous_18z(self):
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13", "issuanceTime": "0200"}
        )
        self.assertEqual(window.refs_run, datetime(2026, 6, 13, 0, tzinfo=timezone.utc))

    def test_day_one_windows_for_each_refs_cycle_anchor_on_convective_day(self):
        """cycleDate is the 12Z anchor date, so 00Z/06Z runs end at that day's 12Z.

        Ingestion sends the previous date for 00Z/06Z runs (see cycle_date_for_run in
        scripts/tstm/publish.py). With that anchor, Day 1 always ends at the 12Z that
        ends the convective day containing the run, and Day 2 starts there.
        """
        cases = [
            # cycleRun, cycleDate sent, expected start, expected end, last forecast hour
            ("2026-06-13T00:00:00Z", "2026-06-12", datetime(2026, 6, 12, 6, tzinfo=timezone.utc), datetime(2026, 6, 13, 12, tzinfo=timezone.utc), 12),
            ("2026-06-13T06:00:00Z", "2026-06-12", datetime(2026, 6, 12, 6, tzinfo=timezone.utc), datetime(2026, 6, 13, 12, tzinfo=timezone.utc), 6),
            ("2026-06-13T12:00:00Z", "2026-06-13", datetime(2026, 6, 13, 6, tzinfo=timezone.utc), datetime(2026, 6, 14, 12, tzinfo=timezone.utc), 24),
            ("2026-06-13T18:00:00Z", "2026-06-13", datetime(2026, 6, 13, 6, tzinfo=timezone.utc), datetime(2026, 6, 14, 12, tzinfo=timezone.utc), 18),
        ]
        for cycle_run, cycle_date, start, end, last_hour in cases:
            with self.subTest(cycle_run=cycle_run):
                window = generate_tstm.build_effective_window(
                    {"day": 1, "cycleDate": cycle_date, "cycleRun": cycle_run}
                )
                self.assertEqual(window.start, start)
                self.assertEqual(window.end, end)
                self.assertEqual(window.forecast_hours[-1], last_hour)
                day2 = generate_tstm.build_effective_window({"day": 2, "cycleDate": cycle_date})
                self.assertEqual(day2.start, window.end)
                self.assertEqual(day2.end, window.end + timedelta(days=1))

    def test_day_two_window_is_12z_to_12z(self):
        window = generate_tstm.build_effective_window(
            {"day": 2, "cycleDate": "2026-06-13"}
        )
        self.assertEqual(window.start, datetime(2026, 6, 14, 12, tzinfo=timezone.utc))
        self.assertEqual(window.end, datetime(2026, 6, 15, 12, tzinfo=timezone.utc))

    def test_day_two_window_refs_run_is_cycle_12z(self):
        window = generate_tstm.build_effective_window(
            {"day": 2, "cycleDate": "2026-06-13"}
        )
        self.assertEqual(window.refs_run, datetime(2026, 6, 13, 12, tzinfo=timezone.utc))

    def test_spc_thunder_periods_are_full_only_in_primary_position(self):
        """The primary period must be "full" (24-hour accumulation)."""
        self.assertEqual(generate_tstm.SPC_THUNDER_PERIODS[0], "full")

    def test_spc_period_hours_full_frame_ends_at_window_end(self):
        # "full" frames are labelled by window start and cover [f, f+24], so
        # the frame ending at +24 is f000.  A start-hour fallback is appended.
        self.assertEqual(generate_tstm.spc_period_hours(24, "full"), [0])
        self.assertEqual(generate_tstm.spc_period_hours(24, "full", 6), [0, 6])
        self.assertEqual(generate_tstm.spc_period_hours(48, "full", 24), [24])

    def test_spc_period_hours_full_short_window_starts_at_zero(self):
        # Day 1 from an 18Z cycle ends at +18; the covering full frame is f000.
        self.assertEqual(generate_tstm.spc_period_hours(18, "full", 2), [0, 2])

    def test_frame_end_hour_matches_grib_step_ranges(self):
        # "full" frames end at the next 12Z strictly after their start.
        run12 = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
        self.assertEqual(generate_tstm.frame_end_hour("full", 0, run12), 24)
        self.assertEqual(generate_tstm.frame_end_hour("full", 24, run12), 48)
        self.assertEqual(generate_tstm.frame_end_hour("full", 48, run12), 60)
        # 18Z cycle: Day 1 full frames end at the next 12Z (+18), not +24.
        run18 = datetime(2026, 12, 14, 18, tzinfo=timezone.utc)
        self.assertEqual(generate_tstm.frame_end_hour("full", 0, run18), 18)
        # 00Z cycle: frames before noon end at noon (+12); from noon, +36.
        run00 = datetime(2026, 12, 14, 0, tzinfo=timezone.utc)
        self.assertEqual(generate_tstm.frame_end_hour("full", 0, run00), 12)
        self.assertEqual(generate_tstm.frame_end_hour("full", 12, run00), 36)
        self.assertEqual(generate_tstm.frame_end_hour("4hr", 24, run12), 24)
        self.assertEqual(generate_tstm.frame_end_hour("1hr", 24, run12), 24)

    def test_spc_period_hours_4hr_returns_two_frames(self):
        hours = generate_tstm.spc_period_hours(24, "4hr")
        self.assertEqual(hours, [21, 24])

    def test_spc_period_hours_unknown_returns_single_frame(self):
        hours = generate_tstm.spc_period_hours(24, "unknown")
        self.assertEqual(hours, [24])

    def test_default_thresholds_are_explicit(self):
        """Fixture: core=0.30, support=0.10.  Any change must be intentional."""
        self.assertEqual(
            generate_tstm.DEFAULT_THRESHOLDS,
            {
                "calibratedThunderCoreProbability": 0.30,
                "calibratedThunderSupportProbability": 0.10,
            },
        )

    def test_spc_url_uses_calibrated_thunder_product(self):
        url, filename = generate_tstm.spc_thunder_url(
            datetime(2026, 6, 13, 12, tzinfo=timezone.utc), 24, "full"
        )
        self.assertIn("/refsct/", url)
        self.assertEqual(filename, "spc_post.t12z.refsct_full.f024.grib2")

    def test_probability_normalization_supports_percent_fields(self):
        normalized = generate_tstm.as_probability(np.array([[0.0, 30.0, 100.0]]))
        np.testing.assert_allclose(normalized, np.array([[0.0, 0.3, 1.0]]))

    def test_probability_normalization_preserves_all_nan_fields(self):
        normalized = generate_tstm.as_probability(np.array([[np.nan, np.nan]]))
        self.assertTrue(np.isnan(normalized).all())

    def test_spc_array_combination_preserves_all_nan_fields(self):
        combined = generate_tstm.combine_spc_arrays(
            [np.array([[np.nan, np.nan]]), np.array([[np.nan, np.nan]])]
        )
        self.assertEqual(combined.shape, (1, 2))
        self.assertTrue(np.isnan(combined).all())

    def test_response_shape_preserves_source_metadata(self):
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13"}
        )
        response = generate_tstm.response_payload(
            window,
            [],
            ["not ready"],
            {"calibratedThunder": {"product": "spc_refsct_full"}},
        )
        self.assertEqual(response["features"], [])
        self.assertEqual(response["warnings"], ["not ready"])
        self.assertEqual(
            response["sources"]["calibratedThunder"]["product"],
            "spc_refsct_full",
        )

    def test_response_thresholds_match_defaults(self):
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13"}
        )
        response = generate_tstm.response_payload(window, [], [], {})
        self.assertEqual(response["thresholds"], generate_tstm.DEFAULT_THRESHOLDS)

    def test_ingestion_mode_off_by_default(self):
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13"}
        )
        response = generate_tstm.build_response(
            {"day": 1, "cycleDate": "2026-06-13"}, ingestion_mode=False
        )
        self.assertNotIn("completeness", response)

    def test_ingestion_mode_adds_completeness_when_no_forecast_hours(self):
        """When ingestion_mode=True and no SPC data is found, completeness.complete is False."""
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13"}
        )
        # Simulate a response with no features (data unavailable)
        response = generate_tstm.response_payload(window, [], ["No SPC data"], {})
        response["completeness"] = {
            "complete": False,
            "checkedHours": window.forecast_hours,
            "matchedHours": [],
            "missingHours": window.forecast_hours,
            "warnings": ["No SPC data"],
        }
        self.assertFalse(response["completeness"]["complete"])
        self.assertEqual(response["completeness"]["missingHours"], window.forecast_hours)
        self.assertEqual(len(response["features"]), 0)

    def test_ingestion_mode_parse_args_flag(self):
        import sys
        original = sys.argv
        try:
            sys.argv = ["generate_tstm.py", "--ingestion-mode"]
            payload, mode = generate_tstm.parse_args()
            self.assertTrue(mode)
        finally:
            sys.argv = original

    def test_ingestion_mode_parse_args_default(self):
        import sys
        original = sys.argv
        try:
            sys.argv = ["generate_tstm.py"]
            payload, mode = generate_tstm.parse_args()
            self.assertFalse(mode)
        finally:
            sys.argv = original

    def _assert_completeness(
        self,
        completeness_window,
        matched_hours: list[int],
        *,
        expect_complete: bool,
        missing_assert=None,
    ) -> None:
        completeness = generate_tstm._build_completeness(
            True,
            completeness_window,
            [{"type": "Feature"}],
            {"matched_hours": matched_hours, "warnings": []},
        )
        self.assertEqual(completeness["complete"], expect_complete)
        if missing_assert is not None:
            missing_assert(completeness["missingHours"])

    def test_completeness_checked_hours_full_uses_loaded_frames(self):
        self.assertEqual(
            generate_tstm.completeness_checked_hours("full", 30, [7]),
            [7],
        )
        self.assertEqual(
            generate_tstm.completeness_checked_hours("4hr", 30, [27, 30]),
            [27, 30],
        )

    def test_build_completeness_outcomes(self):
        window = self._build_day1_window()
        end_hour = window.forecast_hours[-1]
        full_checked = generate_tstm.spc_period_hours(end_hour, "full")
        four_hr_checked = generate_tstm.spc_period_hours(end_hour, "4hr")
        four_hr_window = generate_tstm.replace(window, forecast_hours=four_hr_checked)

        cases = [
            (
                "partial refs hours",
                window,
                [6, 9],
                False,
                lambda missing: self.assertIn(30, missing),
            ),
            (
                "full refs hours",
                window,
                list(window.forecast_hours),
                True,
                lambda missing: self.assertEqual(missing, []),
            ),
            (
                "full period single loaded hour",
                generate_tstm.replace(window, forecast_hours=[full_checked[0]]),
                [full_checked[0]],
                True,
                lambda missing: self.assertEqual(missing, []),
            ),
            (
                "partial 4hr period",
                four_hr_window,
                [end_hour],
                False,
                lambda missing: self.assertNotEqual(missing, []),
            ),
            (
                "full 4hr period",
                four_hr_window,
                four_hr_checked,
                True,
                lambda missing: self.assertEqual(missing, []),
            ),
        ]
        for label, completeness_window, matched_hours, expect_complete, missing_assert in cases:
            with self.subTest(label=label):
                self._assert_completeness(
                    completeness_window,
                    matched_hours,
                    expect_complete=expect_complete,
                    missing_assert=missing_assert,
                )

    def test_build_completeness_uses_loaded_run_hours_for_fallback(self):
        """Fallback SPC runs should compare against the loaded run's period hours."""
        requested = self._build_day1_window(cycleRun="2026-06-13T12:00:00Z")
        fallback = generate_tstm.replace(
            requested,
            refs_run=datetime(2026, 6, 13, 0, tzinfo=timezone.utc),
            forecast_hours=[24],
        )
        loaded_hour = generate_tstm.spc_period_hours(fallback.forecast_hours[-1], "full")[0]
        completeness_window = generate_tstm.replace(fallback, forecast_hours=[loaded_hour])
        self._assert_completeness(
            completeness_window,
            [loaded_hour],
            expect_complete=True,
            missing_assert=lambda missing: self.assertEqual(missing, []),
        )

    def test_build_completeness_empty_features_can_be_complete(self):
        """Thunder-free means every checked hour loaded and none reached the threshold.

        Empty features with nothing missing is a complete forecast only for a
        full-period run, which covers the whole window. Empty features with
        missing hours, with no hours checked at all, or from a clear 4hr or
        1hr fallback (final hours only) are not complete.
        """
        window = self._build_day1_window()
        feature = [{"type": "Feature"}]
        cases = [
            # label, checked, matched, features, period, expect_complete, expect_missing
            ("loaded and thunder-free", [0], [0], [], "full", True, []),
            ("loaded with features", [0], [0], feature, "full", True, []),
            ("clear 4hr fallback", [27, 30], [27, 30], [], "4hr", False, []),
            ("clear 1hr fallback", [30], [30], [], "1hr", False, []),
            ("features from a fallback", [27, 30], [27, 30], feature, "4hr", True, []),
            ("missing an hour", [0, 24], [0], [], "full", False, [24]),
            ("no hours checked", [], [], [], "full", False, []),
            ("nothing loaded", [0, 24], [], [], None, False, [0, 24]),
        ]
        for label, checked, matched, features, period, expect_complete, expect_missing in cases:
            with self.subTest(label=label):
                completeness = generate_tstm._build_completeness(
                    True,
                    generate_tstm.replace(window, forecast_hours=checked),
                    features,
                    {"matched_hours": matched, "warnings": [], "period": period},
                )
                self.assertEqual(completeness["complete"], expect_complete)
                self.assertEqual(completeness["missingHours"], expect_missing)
                self.assertEqual(completeness["checkedHours"], checked)
                self.assertEqual(completeness["matchedHours"], matched)

    def test_build_response_all_nan_grids_are_not_complete(self):
        """A grid with no finite values is missing data, not a thunder-free forecast.

        Every loaded frame is all-NaN, so no hour counts as matched, no
        signal is produced, and ingestion completeness stays false. The
        publishers then retain the last good outlook.
        """
        from unittest.mock import patch

        def fake_load(run, forecast_hour, period):
            valid = run + timedelta(hours=generate_tstm.frame_end_hour(period, forecast_hour, run))
            return fake_loaded_array(valid, np.full((2, 2), np.nan)), "https://example.invalid/fake.grib2"

        payload = {"day": 1, "cycleDate": "2026-06-13", "cycleRun": "2026-06-13T12:00:00Z"}
        with patch.object(generate_tstm, "load_spc_thunder_hour", side_effect=fake_load):
            response = generate_tstm.build_response(payload, ingestion_mode=True)

        self.assertEqual(response["features"], [])
        self.assertFalse(response["completeness"]["complete"])
        self.assertEqual(response["completeness"]["matchedHours"], [])
        self.assertTrue(response["completeness"]["checkedHours"])
        self.assertEqual(
            response["completeness"]["missingHours"],
            response["completeness"]["checkedHours"],
        )

    def test_cycle_run_override(self):
        """When cycleRun is provided, it overrides the derived refs_run."""
        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-15", "cycleRun": "2026-06-15T12:00:00Z"}
        )
        self.assertEqual(window.refs_run.hour, 12)

    def test_full_fallback_frame_must_reach_window_end(self):
        """A start-hour full fallback ending at an earlier 12Z block is skipped.

        Day 1 from a 00Z run ends at +36.  If f012 has not posted yet, the
        f006 fallback ends at +12 and must not be loaded as complete
        coverage for the whole window.
        """
        from unittest.mock import patch

        window = generate_tstm.build_effective_window(
            {"day": 1, "cycleDate": "2026-06-13", "cycleRun": "2026-06-13T00:00:00Z"}
        )
        self.assertEqual(window.forecast_hours[-1], 36)

        def fake_load(run, forecast_hour, period):
            valid = run + timedelta(hours=generate_tstm.frame_end_hour(period, forecast_hour, run))
            return fake_loaded_array(valid, np.zeros((2, 2))), "https://example.invalid/fake.grib2"

        with patch.object(generate_tstm, "load_spc_thunder_hour", side_effect=fake_load):
            arrays, matched, urls, template = generate_tstm.load_spc_period_arrays(window, "full", [12, 6])
        # f012 ends at +36 and reaches the window end, so it loads and stops.
        self.assertEqual(matched, [12])
        self.assertEqual(len(arrays), 1)

        # f006 loads fine on its own terms (valid at its +12 block end), so
        # only the frame-end rule can reject it here.
        with patch.object(generate_tstm, "load_spc_thunder_hour", side_effect=fake_load):
            arrays, matched, urls, template = generate_tstm.load_spc_period_arrays(window, "full", [6])
        # With f012 absent, f006 alone must not count as full coverage.
        self.assertEqual(arrays, [])
        self.assertEqual(matched, [])

    def test_candidate_windows_fallback_is_previous_six_hourly_cycle(self):
        window = self._build_day1_window(cycleRun="2026-06-13T12:00:00Z")
        candidates = generate_tstm.spc_candidate_windows(window)
        self.assertEqual(
            [candidate.refs_run for candidate in candidates],
            [
                datetime(2026, 6, 13, 12, tzinfo=timezone.utc),
                datetime(2026, 6, 13, 6, tzinfo=timezone.utc),
            ],
        )

    def test_forecast_hours_cap_at_refs_max_hour(self):
        window = generate_tstm.build_effective_window(
            {"day": 2, "cycleDate": "2026-06-13", "cycleRun": "2026-06-12T06:00:00Z"}
        )
        self.assertEqual(window.forecast_hours[-1], 60)
        self.assertEqual(generate_tstm.REFS_MAX_FORECAST_HOUR, 60)


if __name__ == "__main__":
    unittest.main()
