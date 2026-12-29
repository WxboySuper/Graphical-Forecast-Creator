/**
 * Account dashboard tests: the account totals count cloud saves as
 * well as device saves, de-duplicated so one forecast saved both ways counts
 * once, and never lower the lifetime numbers already shown.
 */
import { render, screen } from "@testing-library/react";
import { BrowserRouter } from "react-router";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import forecastReducer, { type ForecastState, type SavedCycle } from "../store/forecastSlice";
import { AccountMetrics } from "./AccountDashboard";

jest.mock("../auth/AuthProvider", () => ({ useAuth: jest.fn() }));
jest.mock("../billing/EntitlementProvider", () => ({ useEntitlement: jest.fn() }));
jest.mock("../metrics/useUserMetrics", () => ({ useUserMetrics: jest.fn() }));
jest.mock("../hooks/useCloudCycles", () => ({ useCloudCycles: jest.fn() }));

const mockUseAuth = jest.requireMock("../auth/AuthProvider").useAuth as jest.Mock;
const mockUseEntitlement = jest.requireMock("../billing/EntitlementProvider").useEntitlement as jest.Mock;
const mockUseUserMetrics = jest.requireMock("../metrics/useUserMetrics").useUserMetrics as jest.Mock;
const mockUseCloudCycles = jest.requireMock("../hooks/useCloudCycles").useCloudCycles as jest.Mock;

const USER_ID = "user-1";

const square = {
  type: "Feature" as const,
  properties: {},
  geometry: { type: "Polygon" as const, coordinates: [[[-98, 34], [-96, 34], [-96, 36], [-98, 36], [-98, 34]]] },
};

/** Minimal saved cycle with one outlook day, so it counts as a real forecast. */
const savedCycle = (id: string, cycleDate: string, forecastDays: number): SavedCycle => ({
  id,
  timestamp: `${cycleDate}T12:00:00.000Z`,
  cycleDate,
  workspaceId: "severe",
  stats: { forecastDays, totalOutlooks: 1, totalFeatures: 1 },
  forecastCycle: {
    cycleDate,
    currentDay: 1,
    days: {
      1: {
        day: 1,
        data: { tornado: new Map([["10%", [square]]]) },
        metadata: { issueDate: cycleDate, validDate: cycleDate, issuanceTime: "0600", createdAt: cycleDate, lastModified: cycleDate },
      },
    },
  },
} as unknown as SavedCycle);

const cloudCycle = (id: string, cycleDate: string, forecastDays: number) => ({
  id,
  userId: USER_ID,
  label: `Cloud ${id}`,
  cycleDate,
  createdAt: `${cycleDate}T12:00:00.000Z`,
  updatedAt: `${cycleDate}T12:00:00.000Z`,
  forecastDays,
  totalOutlooks: 1,
  totalFeatures: 1,
  isReadOnly: false,
});

const renderMetrics = ({
  premiumActive = true,
  savedCycles = [] as SavedCycle[],
  lifetimeCycleStats,
  cloud = [] as ReturnType<typeof cloudCycle>[],
  openForecast,
}: {
  premiumActive?: boolean;
  savedCycles?: SavedCycle[];
  lifetimeCycleStats?: { totalCyclesMade: number; totalForecastsMade: number };
  cloud?: ReturnType<typeof cloudCycle>[];
  /** The forecast open in the editor, built from a saved cycle's snapshot. */
  openForecast?: SavedCycle;
} = {}) => {
  mockUseEntitlement.mockReturnValue({ premiumActive });
  mockUseCloudCycles.mockReturnValue({ cycles: cloud, loading: false, error: null });
  const base = forecastReducer(undefined, { type: "init" });
  // Without lifetime stats the totals fall back to the device saves, as on a fresh device.
  const forecast: ForecastState = {
    ...base,
    savedCycles,
    lifetimeCycleStats,
    ...(openForecast ? { forecastCycle: openForecast.forecastCycle } : {}),
  };
  const store = configureStore({
    reducer: { forecast: forecastReducer },
    preloadedState: { forecast },
  });
  return render(
    <Provider store={store}>
      <BrowserRouter>
        <AccountMetrics>
          <div />
        </AccountMetrics>
      </BrowserRouter>
    </Provider>,
  );
};

/** Reads the value shown under a summary tile label. */
/** Tiles have no role of their own, so the value is read from the tile that holds the label. */
const tileValue = (label: string): string | null => {
  const labelNode = screen.getByText(label);
  // eslint-disable-next-line testing-library/no-node-access -- the tile markup is the only link between label and value
  return labelNode.parentElement?.querySelector("strong")?.textContent ?? null;
};

beforeEach(() => {
  localStorage.clear();
  mockUseAuth.mockReturnValue({ status: "signed_in", user: { uid: USER_ID, email: null, providerData: [] } });
  mockUseUserMetrics.mockReturnValue({
    metrics: {
      uid: USER_ID,
      activeDayStreak: 0,
      totalActiveDays: 0,
      cyclesCreated: 0,
      cloudCyclesSaved: 0,
      discussionsWritten: 0,
      verificationSessionsRun: 0,
      lastActiveDate: null,
      updatedAt: null,
    },
    loading: false,
    error: null,
  });
});

describe("account totals with cloud saves", () => {
  test("counts cloud-only saves for a premium account with no device saves", () => {
    renderMetrics({ cloud: [cloudCycle("c1", "2026-03-02", 3), cloudCycle("c2", "2026-03-09", 2)] });

    expect(tileValue("Total forecasts made")).toBe("5");
    expect(tileValue("Total cycles made")).toBe("2");
  });

  test("counts a forecast saved both on the device and in the cloud once", () => {
    renderMetrics({
      savedCycles: [savedCycle("local-1", "2026-03-02", 3)],
      cloud: [cloudCycle("c1", "2026-03-02", 3)],
    });

    expect(tileValue("Total forecasts made")).toBe("3");
    expect(tileValue("Total cycles made")).toBe("1");
  });

  test("adds cloud-only saves on top of the lifetime numbers without lowering them", () => {
    renderMetrics({
      lifetimeCycleStats: { totalCyclesMade: 10, totalForecastsMade: 40 },
      cloud: [cloudCycle("c1", "2026-03-02", 3), cloudCycle("c2", "2026-03-09", 2)],
    });

    expect(tileValue("Total forecasts made")).toBe("45");
    expect(tileValue("Total cycles made")).toBe("12");
  });

  test("a free account keeps the device-only totals", () => {
    renderMetrics({ premiumActive: false, cloud: [cloudCycle("c1", "2026-03-02", 3)] });

    expect(tileValue("Total forecasts made")).toBe("0");
    expect(tileValue("Total cycles made")).toBe("0");
  });

  test("keeps the lifetime totals after a cloud save that was counted is deleted", () => {
    const seen = renderMetrics({ cloud: [cloudCycle("c1", "2026-03-02", 3)] });
    expect(tileValue("Total forecasts made")).toBe("3");
    seen.unmount();

    renderMetrics({ cloud: [] });

    expect(tileValue("Total forecasts made")).toBe("3");
    expect(tileValue("Total cycles made")).toBe("1");
  });

  test("does not count the open forecast again when its cloud copy has the same date", () => {
    renderMetrics({
      openForecast: savedCycle("open", "2026-03-02", 1),
      cloud: [cloudCycle("c1", "2026-03-02", 1)],
    });

    expect(tileValue("Total forecasts made")).toBe("1");
    expect(tileValue("Total cycles made")).toBe("1");
  });

  test("does not count a forecast twice once it is saved on the device while still open", () => {
    renderMetrics({
      savedCycles: [savedCycle("local-1", "2026-03-02", 1)],
      openForecast: savedCycle("open", "2026-03-02", 1),
    });

    expect(tileValue("Total forecasts made")).toBe("1");
    expect(tileValue("Total cycles made")).toBe("1");
  });

  test("does not label the cloud-inclusive totals as on this device", () => {
    renderMetrics({ cloud: [cloudCycle("c1", "2026-03-02", 3)] });

    expect(screen.queryByText("On this device")).not.toBeInTheDocument();
    expect(screen.getByText("Forecast totals")).toBeInTheDocument();
  });
});
