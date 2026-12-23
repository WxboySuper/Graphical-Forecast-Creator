/**
 * Cloud library page tests. Verify cloud cycle listing, selection, and user actions.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter } from "react-router";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import forecastReducer from "../store/forecastSlice";
import themeReducer from "../store/themeSlice";
import CloudLibraryPage from "./CloudLibraryPage";
import { getDefaultForecastWorkspacePath, getForecastWorkspacePath, isSupportedCloudLoadWorkspace } from "../routing/forecastWorkspaceRoutes";
import { buildCloudSessionPayload } from "../utils/forecastWorkspacePersistence";
import { serializeForecastWorkspace } from "../utils/forecastWorkspacePersistenceAdapter";
import { serializeForecast } from "../utils/fileUtils";
import { getMismatchedCloudWorkspaceId, parseStoredForecastPayload } from "./forecastPageController";
import { getForecastWorkspace } from "../config/forecastWorkspaces";

const mockNavigate = jest.fn();
jest.mock("react-router", () => ({
  ...jest.requireActual("react-router"),
  useNavigate: () => mockNavigate,
}));

jest.mock("../auth/AuthProvider", () => ({
  useAuth: jest.fn(),
}));
jest.mock("../billing/EntitlementProvider", () => ({
  useEntitlement: jest.fn(),
}));
jest.mock("../hooks/useCloudCycles", () => ({
  useCloudCycles: jest.fn(),
}));

jest.mock("./cloudLibraryWorkspace", () => {
  const actual = jest.requireActual("./cloudLibraryWorkspace");
  return {
    ...actual,
    getCloudLibraryTabs: jest.fn(actual.getCloudLibraryTabs),
  };
});

const mockUseAuth = jest.requireMock("../auth/AuthProvider").useAuth as jest.Mock;
const mockUseEntitlement = jest.requireMock("../billing/EntitlementProvider").useEntitlement as jest.Mock;
const mockUseCloudCycles = jest.requireMock("../hooks/useCloudCycles").useCloudCycles as jest.Mock;

const makeStore = () =>
  configureStore({
    reducer: { forecast: forecastReducer, theme: themeReducer },
  });

const cloudCyclesResult = (overrides: Record<string, unknown> = {}) => ({
  cycles: [],
  loading: false,
  error: null as string | null,
  loadCycle: jest.fn(),
  deleteCycle: jest.fn(),
  renameCycle: jest.fn(),
  refreshCycles: jest.fn(),
  ...overrides,
});

const renderPage = (store = makeStore()) =>
  render(
    <Provider store={store}>
      <BrowserRouter>
        <CloudLibraryPage />
      </BrowserRouter>
    </Provider>
  );

describe("CloudLibraryPage", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    mockUseAuth.mockReset();
    mockUseEntitlement.mockReset();
    mockUseCloudCycles.mockReset();
    mockUseCloudCycles.mockReturnValue(cloudCyclesResult());
    mockUseEntitlement.mockReturnValue({ premiumActive: false, effectiveSource: "local" });
    mockNavigate.mockClear();
  });

  it("shows the signed-out gate when no user is present", () => {
    mockUseAuth.mockReturnValue({ user: null });
    renderPage();
    expect(screen.getByText(/Sign in to use your cloud library/i)).toBeTruthy();
  });

  it("renders the signed-in library header for a free user", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    renderPage();
    expect(screen.getByText(/No cloud cycles saved yet/i)).toBeTruthy();
  });

  it("does not tell a signed-in free user to sign in", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    renderPage();
    expect(screen.queryByText(/signing in restores access/i)).toBeNull();
    expect(screen.getByText(/cloud saves need premium/i)).toBeTruthy();
  });

  it("labels a signed-in free user's access consistently with the expired-premium state", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    renderPage();
    expect(screen.queryByText("Locked")).toBeNull();
    expect(screen.getAllByText("Read-only").length).toBeGreaterThan(0);
    expect(screen.getByText("Readable")).toBeTruthy();
  });

  it("shows an expired-premium notice when entitlement lapsed from Stripe", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseEntitlement.mockReturnValue({ premiumActive: false, effectiveSource: "stripe" });
    renderPage();
    expect(screen.getAllByText(/read-only/i).length).toBeGreaterThan(0);
  });

  it("shows the expired-premium notice when the Clerk worker reports no source after a subscription ended", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseEntitlement.mockReturnValue({ premiumActive: false, effectiveSource: "none", hasSubscriptionHistory: true });
    renderPage();
    expect(screen.getAllByText(/read-only/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Premium expired").length).toBeGreaterThan(0);
  });

  it("does not show the expired-premium notice for a free account that never subscribed", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseEntitlement.mockReturnValue({ premiumActive: false, effectiveSource: "none", hasSubscriptionHistory: false });
    renderPage();
    expect(screen.getByText("Free plan")).toBeTruthy();
  });

  it("keeps Delete but hides Rename for a lapsed premium user", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseEntitlement.mockReturnValue({ premiumActive: false, effectiveSource: "stripe" });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }] })
    );
    renderPage();
    expect(screen.getByRole("button", { name: /^Delete$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Rename$/ })).toBeNull();
  });

  it("shows Rename and Delete to an active premium user", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseEntitlement.mockReturnValue({ premiumActive: true, effectiveSource: "stripe" });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }] })
    );
    renderPage();
    expect(screen.getByRole("button", { name: /^Rename$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Delete$/ })).toBeInTheDocument();
  });

  it("shows a feedback card when an error is present", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(cloudCyclesResult({ error: "Failed to load cloud cycles" }));
    renderPage();
    expect(screen.getAllByText(/failed to load cloud cycles/i)).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent(/failed to load cloud cycles/i);
  });

  it("separates saved cycles into workspace tabs", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );

    renderPage();
    expect(screen.getByRole("tab", { name: /All 2/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Severe 1/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Winter 0/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Custom 1/i })).toBeInTheDocument();
    expect(screen.getByText("Severe save")).toBeInTheDocument();
    expect(screen.getByText("Custom save")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Custom 1/i }));
    expect(screen.getByText("1 cloud cycle")).toBeInTheDocument();
    expect(screen.queryByText("Severe save")).not.toBeInTheDocument();
    expect(screen.getByText("Custom save")).toBeInTheDocument();
  });

  it("uses workspace-specific empty copy for an empty tab", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }] })
    );

    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /Custom 0/i }));
    expect(screen.getByText("No Custom cloud cycles saved yet")).toBeInTheDocument();
  });

  it.each([
    ["mesoscale", false, "local", "Mesoscale"],
    ["tropical", true, "stripe", "Tropical"],
  ] as const)(
    "does not fetch a cloud cycle owned by hidden workspace %s (premium: %s, source: %s)",
    async (workspaceId, premiumActive, effectiveSource, workspaceLabel) => {
      mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
      mockUseEntitlement.mockReturnValue({ premiumActive, effectiveSource });
      const loadCycle = jest.fn();
      mockUseCloudCycles.mockReturnValue(
        cloudCyclesResult({
          cycles: [{ id: `${workspaceId}-1`, workspaceId, label: `${workspaceId} save` }],
          loadCycle,
        })
      );
      window.history.replaceState({}, "", "/cloud");

      renderPage();
      expect(screen.getByRole("tab", { name: "All 1" })).toHaveAttribute("aria-selected", "true");
      fireEvent.click(screen.getByRole("button", { name: "Load" }));

      expect(await screen.findByText(`${workspaceLabel} cloud loading is not available yet. Your save is still stored.`)).toBeInTheDocument();
      expect(loadCycle).not.toHaveBeenCalled();
      expect(sessionStorage.length).toBe(0);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe("/cloud");
    }
  );

  it("loads an exposed Custom cloud cycle into the matching forecast editor", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/custom-load" }).forecastCycle;
    const payload = serializeForecastWorkspace("custom", cycle, { center: [0, 0], zoom: 4 });
    const loadCycle = jest.fn().mockResolvedValue(payload);
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "custom-1", workspaceId: "custom", label: "Custom save" }], loadCycle })
    );

    renderPage();
    const loadButton = screen.getByRole("button", { name: /load/i });
    expect(loadButton).not.toHaveAttribute("aria-disabled");
    expect(loadButton).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(/is not available yet/i)).not.toBeInTheDocument();
    fireEvent.click(loadButton);
    await waitFor(() => expect(loadCycle).toHaveBeenCalledWith("custom-1", { allowWinter: true }));
    expect(mockNavigate).toHaveBeenCalledWith(getForecastWorkspacePath("custom"));
    expect(sessionStorage.length).toBeGreaterThan(0);
  });

  it("keeps Severe Load fully enabled without a support hint", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }] })
    );

    renderPage();
    const loadButton = screen.getByRole("button", { name: /load/i });
    expect(loadButton).not.toBeDisabled();
    expect(loadButton).not.toHaveAttribute("aria-disabled");
    expect(loadButton).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(/is not available yet/i)).not.toBeInTheDocument();
  });

  it("navigates to the canonical Severe route when loading a supported cycle", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/severe-load" }).forecastCycle;
    const loadCycle = jest.fn().mockResolvedValue(serializeForecastWorkspace("severe", cycle, { center: [0, 0], zoom: 4 }));
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /load/i }));

    await waitFor(() => expect(loadCycle).toHaveBeenCalledWith("severe-1", { allowWinter: true }));
    expect(mockNavigate).toHaveBeenCalledWith(getDefaultForecastWorkspacePath());
  });

  it("keeps the editor closed when the loaded payload cannot be staged", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const loadCycle = jest.fn().mockResolvedValue({ version: 1 });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /load/i }));

    await waitFor(() => expect(loadCycle).toHaveBeenCalledWith("severe-1", { allowWinter: true }));
    expect(await screen.findAllByText('Unable to hand this cloud cycle off to the editor. Your save is still stored.')).toHaveLength(2);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("cloudCyclePayload:severe:user-user-1")).toBeNull();
  });

  it("stages a Custom cloud load that only the Custom workspace can restore", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/custom-roundtrip" }).forecastCycle;
    const payload = serializeForecastWorkspace("custom", cycle, { center: [0, 0], zoom: 4 });
    const loadCycle = jest.fn().mockResolvedValue(payload);
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "custom-1", workspaceId: "custom", label: "Custom save" }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /load/i }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(getForecastWorkspacePath("custom")));
    const staged = sessionStorage.getItem("cloudCyclePayload:custom:user-user-1");
    expect(staged).not.toBeNull();
    expect(parseStoredForecastPayload(staged, "custom")).toEqual(JSON.parse(staged as string));
    expect(getMismatchedCloudWorkspaceId(staged, "severe")).toBe("custom");
    expect(sessionStorage.getItem("cloudCycleMeta:custom:user-user-1"))
      .toBe(JSON.stringify({ id: "custom-1", label: "Custom save" }));
  });

  it("refuses a Severe envelope served for a Custom record instead of staging it", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/custom-mismatch" }).forecastCycle;
    const loadCycle = jest.fn().mockResolvedValue(
      serializeForecastWorkspace("severe", cycle, { center: [0, 0], zoom: 4 }),
    );
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "custom-1", workspaceId: "custom", label: "Custom save" }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /load/i }));

    expect(await screen.findAllByText('Unable to hand this cloud cycle off to the editor. Your save is still stored.')).toHaveLength(2);
    expect(sessionStorage.getItem("cloudCyclePayload:custom:user-user-1")).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("rejects malformed input on a Custom record instead of wrapping it as forecast data", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const loadCycle = jest.fn().mockResolvedValue({ version: 1 });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "custom-1", workspaceId: "custom", label: "Custom save" }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /load/i }));

    expect(await screen.findAllByText('Unable to hand this cloud cycle off to the editor. Your save is still stored.')).toHaveLength(2);
    expect(sessionStorage.getItem("cloudCyclePayload:custom:user-user-1")).toBeNull();
    expect(sessionStorage.getItem("cloudCycleMeta:custom:user-user-1")).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("returns early without calling loadCycle when the selected cycle no longer resolves", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const loadCycle = jest.fn();
    const cycles = [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }];
    mockUseCloudCycles.mockReturnValue(cloudCyclesResult({ cycles, loadCycle }));

    renderPage();
    const loadButton = screen.getByRole("button", { name: /load/i });
    cycles.splice(0, 1);
    fireEvent.click(loadButton);

    await waitFor(() => expect(loadCycle).not.toHaveBeenCalled());
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('network failure'))],
    ['returns no payload', () => Promise.resolve(null)],
  ])('shows feedback when cloud loading %s', async (_caseName, loadCycleImpl) => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' } });
    const loadCycle = jest.fn(loadCycleImpl);
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: 'severe-1', workspaceId: 'severe', label: 'Severe save' }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /load/i }));

    expect(await screen.findAllByText('Unable to load this cloud cycle right now. Your save is still stored.')).toHaveLength(2);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("disables Load for a hidden workspace and explains the save is still stored", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const loadCycle = jest.fn();
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "meso-1", workspaceId: "mesoscale", label: "Meso save" }], loadCycle })
    );

    renderPage();
    const loadButton = screen.getByRole("button", { name: /load/i });
    expect(loadButton).toHaveAttribute("aria-disabled", "true");
    expect(loadButton).toHaveAttribute("aria-describedby", "cloud-cycle-load-hint-meso-1");
    expect(
      screen.getByText("Mesoscale cloud loading is not available yet. Your save is still stored."),
    ).toBeInTheDocument();

    fireEvent.click(loadButton);
    expect(loadCycle).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("shows resolved workspace ownership in All without inventing gated tabs", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "legacy-1", label: "Legacy save" },
          { id: "odd-1", workspaceId: "not-a-workspace", label: "Odd save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
          { id: "meso-1", workspaceId: "mesoscale", label: "Meso save" },
          { id: "trop-1", workspaceId: "tropical", label: "Trop save" },
        ],
      })
    );

    renderPage();
    expect(screen.getByRole("tab", { name: /All 6/i })).toBeInTheDocument();
    // A record naming an unknown workspace has no owner, so it is not counted
    // under Severe. It stays listed under All instead of disappearing.
    expect(screen.getByRole("tab", { name: /Severe 2/i })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /mesoscale/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /tropical/i })).not.toBeInTheDocument();

    for (const label of ["Severe save", "Legacy save", "Odd save", "Custom save", "Meso save", "Trop save"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText("Unknown workspace")).toBeInTheDocument();

    // Tab label spans plus one ownership badge per matching row.
    expect(screen.getAllByText("Severe")).toHaveLength(3);
    expect(screen.getAllByText("Custom")).toHaveLength(2);
    expect(screen.getAllByText("Mesoscale")).toHaveLength(1);
    expect(screen.getAllByText("Tropical")).toHaveLength(1);

    fireEvent.click(screen.getByRole("tab", { name: /Severe 2/i }));
    expect(screen.getByText("Legacy save")).toBeInTheDocument();
    expect(screen.queryByText("Odd save")).not.toBeInTheDocument();
    expect(screen.queryByText("Meso save")).not.toBeInTheDocument();
    expect(screen.getAllByText("Severe")).toHaveLength(1);
  });

  it("links tabs to their panel for assistive technology", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );

    renderPage();
    const tablist = screen.getByRole("tablist", { name: /cloud library workspaces/i });
    expect(tablist).toBeInTheDocument();

    const allTab = screen.getByRole("tab", { name: /All 2/i });
    expect(allTab).toHaveAttribute("aria-selected", "true");
    expect(allTab).toHaveAttribute("aria-controls", "cloud-library-panel");

    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("id", "cloud-library-panel");
    expect(panel).toHaveAttribute("aria-labelledby", "cloud-library-tab-all");

    fireEvent.click(screen.getByRole("tab", { name: /Custom 1/i }));
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "cloud-library-tab-custom");
    expect(screen.getByRole("tab", { name: /Custom 1/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /All 2/i })).toHaveAttribute("aria-selected", "false");
  });

  it("moves between workspace tabs with arrow keys and moves focus", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );

    renderPage();
    const allTab = screen.getByRole("tab", { name: /All 2/i });
    allTab.focus();
    fireEvent.keyDown(allTab, { key: "ArrowRight" });

    const severeTab = screen.getByRole("tab", { name: /Severe 1/i });
    expect(severeTab).toHaveAttribute("aria-selected", "true");
    expect(severeTab).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "cloud-library-tab-severe");
    expect(screen.getByText("Severe save")).toBeInTheDocument();
    expect(screen.queryByText("Custom save")).not.toBeInTheDocument();

    fireEvent.keyDown(severeTab, { key: "ArrowRight" });
    const winterTab = screen.getByRole("tab", { name: /Winter 0/i });
    expect(winterTab).toHaveAttribute("aria-selected", "true");
    expect(winterTab).toHaveFocus();

    fireEvent.keyDown(winterTab, { key: "ArrowRight" });
    const customTab = screen.getByRole("tab", { name: /Custom 1/i });
    expect(customTab).toHaveAttribute("aria-selected", "true");
    expect(customTab).toHaveFocus();

    fireEvent.keyDown(customTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /All 2/i })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(screen.getByRole("tab", { name: /All 2/i }), { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: /Custom 1/i })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(screen.getByRole("tab", { name: /Custom 1/i }), { key: "Home" });
    expect(screen.getByRole("tab", { name: /All 2/i })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(screen.getByRole("tab", { name: /All 2/i }), { key: "End" });
    expect(screen.getByRole("tab", { name: /Custom 1/i })).toHaveAttribute("aria-selected", "true");
  });

  it("uses roving tabindex so only the active tab is in the tab order", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );
    renderPage();
    expect(screen.getByRole("tab", { name: /All 2/i })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: /Severe 1/i })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tab", { name: /Custom 1/i })).toHaveAttribute("tabindex", "-1");

    fireEvent.click(screen.getByRole("tab", { name: /Custom 1/i }));
    expect(screen.getByRole("tab", { name: /Custom 1/i })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: /All 2/i })).toHaveAttribute("tabindex", "-1");
  });

  it("ignores non-navigation keys without moving selection or focus", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );

    renderPage();
    const allTab = screen.getByRole("tab", { name: /All 2/i });
    allTab.focus();
    fireEvent.keyDown(allTab, { key: "Enter" });

    expect(allTab).toHaveAttribute("aria-selected", "true");
    expect(allTab).toHaveFocus();
    expect(screen.getByRole("tab", { name: /Severe 1/i })).toHaveAttribute("aria-selected", "false");
  });

  it("removes the extra panel tab stop when panel content is interactive", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [{ id: "severe-1", workspaceId: "severe", label: "Severe save" }],
      })
    );

    renderPage();
    expect(screen.getByRole("tabpanel")).not.toHaveAttribute("tabindex");
  });

  it("keeps the panel focusable while loading without interactive content", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(cloudCyclesResult({ cycles: [], loading: true }));

    renderPage();
    expect(screen.getByRole("tabpanel")).toHaveAttribute("tabindex", "0");
  });

  it("rejects an invalid cloud handoff payload instead of wrapping it", () => {
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/test-init" }).forecastCycle;
    const envelope = serializeForecastWorkspace("severe", cycle, { center: [0, 0], zoom: 4 });
    expect(buildCloudSessionPayload("severe", envelope)).toBe(envelope);
    const customEnvelope = serializeForecastWorkspace("custom", cycle, { center: [0, 0], zoom: 4 });
    expect(() => buildCloudSessionPayload("severe", customEnvelope)).toThrow(/different forecast workspace/);
    expect(() => buildCloudSessionPayload("severe", { legacy: true })).toThrow(/not supported by any workspace/);
  });

  it("supports cloud loads only for workspaces with a registered exposed editor route", () => {
    expect(isSupportedCloudLoadWorkspace("severe", getForecastWorkspace("severe"))).toBe(true);
    expect(isSupportedCloudLoadWorkspace("custom", getForecastWorkspace("custom"))).toBe(true);
    expect(isSupportedCloudLoadWorkspace("mesoscale", getForecastWorkspace("mesoscale"))).toBe(false);
    expect(isSupportedCloudLoadWorkspace("tropical", getForecastWorkspace("tropical"))).toBe(false);
    expect(isSupportedCloudLoadWorkspace("winter", getForecastWorkspace("winter"))).toBe(true);
    expect(isSupportedCloudLoadWorkspace("winter", getForecastWorkspace("winter"), "production")).toBe(false);
    expect(isSupportedCloudLoadWorkspace("severe", undefined)).toBe(false);
    expect(isSupportedCloudLoadWorkspace("severe", getForecastWorkspace("custom"))).toBe(false);
  });

  it("restores a bookmarked workspace and preserves unrelated query parameters", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );
    window.history.replaceState({}, "", "/cloud-library?workspace=custom&source=bookmark");

    renderPage();

    expect(screen.getByRole("tab", { name: /Custom 1/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Severe save")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /All 2/i }));
    expect(window.location.search).toBe("?source=bookmark");
  });

  it("normalizes a malformed workspace param to All without losing unrelated params", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );
    window.history.replaceState({}, "", "/cloud-library?workspace=bogus&source=bookmark");
    const entriesBefore = window.history.length;

    renderPage();

    expect(screen.getByRole("tab", { name: /All 2/i })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(window.location.search).toBe("?source=bookmark"));
    expect(window.history.length).toBe(entriesBefore);
    expect(screen.getByText("Severe save")).toBeInTheDocument();
    expect(screen.getByText("Custom save")).toBeInTheDocument();
  });

  it("pushes history for explicit tab clicks so Back returns to the prior tab", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );
    window.history.replaceState({}, "", "/cloud-library");
    const entriesBefore = window.history.length;

    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: /Custom 1/i }));

    expect(window.location.search).toBe("?workspace=custom");
    expect(window.history.length).toBe(entriesBefore + 1);
  });

  it("replaces history for keyboard walks so Arrow/Home/End do not pollute Back", () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [
          { id: "severe-1", workspaceId: "severe", label: "Severe save" },
          { id: "custom-1", workspaceId: "custom", label: "Custom save" },
        ],
      })
    );
    window.history.replaceState({}, "", "/cloud-library");
    const entriesBefore = window.history.length;

    renderPage();
    const allTab = screen.getByRole("tab", { name: /All 2/i });
    allTab.focus();
    fireEvent.keyDown(allTab, { key: "ArrowRight" });

    expect(window.location.search).toBe("?workspace=severe");
    expect(window.history.length).toBe(entriesBefore);

    fireEvent.keyDown(screen.getByRole("tab", { name: /Severe 1/i }), { key: "ArrowRight" });
    expect(window.location.search).toBe("?workspace=winter");
    expect(window.history.length).toBe(entriesBefore);

    fireEvent.keyDown(screen.getByRole("tab", { name: /Winter 0/i }), { key: "ArrowRight" });
    expect(window.location.search).toBe("?workspace=custom");
    expect(window.history.length).toBe(entriesBefore);

    fireEvent.keyDown(screen.getByRole("tab", { name: /Custom 1/i }), { key: "Home" });
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(entriesBefore);
  });

  it("refuses a cloud payload that no workspace classifier accepts", () => {
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/test-init" }).forecastCycle;
    const bare = serializeForecast(cycle, { center: [0, 0], zoom: 4 });

    // Untyped junk must not be wrapped into an envelope that fails on restore.
    expect(() => buildCloudSessionPayload("severe", { legacy: true }))
      .toThrow(/not supported by any workspace/);
    expect(() => buildCloudSessionPayload("severe", { workspaceId: "bogus", forecastCycle: {} }))
      .toThrow(/unknown workspace/);

    // A payload that already names Custom must not be relabeled Severe just
    // because the cloud record's metadata said Severe.
    const declaresCustom = { workspaceId: "custom", ...bare };
    expect(() => buildCloudSessionPayload("severe", declaresCustom)).toThrow(/incomplete or invalid/);
  });

  it("refuses to stage a handoff for a workspace the registry does not know", () => {
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/test-init" }).forecastCycle;
    const bare = serializeForecast(cycle, { center: [0, 0], zoom: 4 });

    expect(() => buildCloudSessionPayload("bogus" as never, bare)).toThrow(/valid workspace/);
    expect(() => buildCloudSessionPayload(undefined as never, bare)).toThrow(/valid workspace/);
  });

  it("refuses to hand off an untagged payload for a non-Severe record", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const cycle = forecastReducer(undefined, { type: "@@cloud-library/bare-custom" }).forecastCycle;
    const loadCycle = jest.fn().mockResolvedValue(serializeForecast(cycle, { center: [0, 0], zoom: 4 }));
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({ cycles: [{ id: "custom-1", workspaceId: "custom", label: "Custom save" }], loadCycle })
    );

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /load/i }));

    await waitFor(() => expect(loadCycle).toHaveBeenCalledWith("custom-1", { allowWinter: true }));
    expect(await screen.findAllByText('Unable to hand this cloud cycle off to the editor. Your save is still stored.')).toHaveLength(2);
    expect(sessionStorage.length).toBe(0);
    expect(window.location.pathname).toBe("/");
  });

  it("refuses to hand off a cloud cycle that names an unknown workspace", async () => {
    mockUseAuth.mockReturnValue({ user: { uid: "user-1" } });
    const loadCycle = jest.fn();
    mockUseCloudCycles.mockReturnValue(
      cloudCyclesResult({
        cycles: [{ id: "rogue-1", workspaceId: "not-a-workspace" as never, label: "Rogue save" }],
        loadCycle,
      })
    );

    renderPage();
    expect(screen.getByRole("button", { name: /load/i })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/Unknown workspace cloud loading is not available yet/i)).toBeInTheDocument();
    expect(loadCycle).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    expect(window.location.pathname).toBe("/");
  });
});