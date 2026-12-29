import type OLFeature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import { handleModifiedFeatures } from "./openLayersForecastFeatureHandlers";
import { toUpdatedCustomFeature, toUpdatedGeoJsonFeature } from "./openLayersMapStyles";
import { updateCustomFeatureForCycle, updateFeature } from "../../store/forecastSlice";

jest.mock("@sentry/react", () => ({ captureException: jest.fn() }));
import { captureException } from "@sentry/react";

jest.mock("./openLayersMapStyles", () => ({
  toUpdatedCustomFeature: jest.fn(),
  toUpdatedGeoJsonFeature: jest.fn(),
}));

jest.mock("../../store/forecastSlice", () => ({
  updateCustomFeatureForCycle: jest.fn((payload: unknown) => ({ type: "customForCycle", payload })),
  removeCustomFeatureForCycle: jest.fn((payload: unknown) => ({ type: "removeCustomForCycle", payload })),
  updateFeature: jest.fn((payload: unknown) => ({ type: "feature", payload })),
}));

const mockedToUpdatedCustom = toUpdatedCustomFeature as unknown as jest.Mock;
const mockedToUpdatedGeoJson = toUpdatedGeoJsonFeature as unknown as jest.Mock;
const mockedUpdateFeature = updateFeature as unknown as jest.Mock;
const mockedUpdateCustom = updateCustomFeatureForCycle as unknown as jest.Mock;
const mockedCaptureException = captureException as jest.Mock;

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const stubFeature = (derivedFrom?: string): OLFeature<Geometry> =>
  ({
    get: (key: string) => (key === "derivedFrom" ? derivedFrom : undefined),
  }) as unknown as OLFeature<Geometry>;

describe("handleModifiedFeatures", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("trims a normal edit and dispatches the outlook update", async () => {
    const feature = stubFeature();
    const updated = { type: "Feature", properties: {} };
    const trimmed = { type: "Feature", properties: { trimmed: true } };
    mockedToUpdatedCustom.mockReturnValue(null);
    mockedToUpdatedGeoJson.mockReturnValue(updated);
    const trimStoredOutlookFeature = jest.fn(async () => trimmed as never);
    const dispatch = jest.fn();

    handleModifiedFeatures([feature], false, {
      currentDay: 1,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      dispatch,
      trimStoredOutlookFeature,
    });

    await flush();

    expect(mockedToUpdatedCustom).toHaveBeenCalledTimes(1);
    expect(mockedToUpdatedGeoJson).toHaveBeenCalledTimes(1);
    expect(trimStoredOutlookFeature).toHaveBeenCalledWith(updated);
    expect(mockedUpdateFeature).toHaveBeenCalledWith({ feature: trimmed, day: 1 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(mockedUpdateCustom).not.toHaveBeenCalled();
  });

  test("skips categorical features derived from auto-generation", async () => {
    const feature = stubFeature("auto-generated");
    const trimStoredOutlookFeature = jest.fn(async () => undefined as never);
    const dispatch = jest.fn();

    handleModifiedFeatures([feature], true, {
      currentDay: 1,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      dispatch,
      trimStoredOutlookFeature: trimStoredOutlookFeature as never,
    });

    await flush();

    expect(mockedToUpdatedCustom).not.toHaveBeenCalled();
    expect(mockedToUpdatedGeoJson).not.toHaveBeenCalled();
    expect(trimStoredOutlookFeature).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  test("trims an edited custom feature and dispatches the custom update", async () => {
    const feature = stubFeature();
    const updated = {
      type: "Feature",
      id: "custom-1",
      geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] },
      properties: { customLayerId: "layer-1", categoryId: "cat-1", title: "Snow" },
    };
    const trimmed = {
      ...updated,
      geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
    };
    mockedToUpdatedCustom.mockReturnValue(updated);
    const trimStoredOutlookFeature = jest.fn(async () => trimmed as never);
    const dispatch = jest.fn();

    handleModifiedFeatures([feature], false, {
      currentDay: 1,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      dispatch,
      trimStoredOutlookFeature,
    });

    await flush();

    expect(trimStoredOutlookFeature).toHaveBeenCalledWith(updated);
    expect(mockedUpdateCustom).toHaveBeenCalledWith({ feature: trimmed, day: 1, cycleDate: "2026-07-17", cycleGeneration: 0 });
    expect(dispatch).toHaveBeenCalledWith({
      type: "customForCycle",
      payload: { feature: trimmed, day: 1, cycleDate: "2026-07-17", cycleGeneration: 0 },
    });
    expect(mockedUpdateFeature).not.toHaveBeenCalled();
  });

  test("keeps a custom edit on its original day and cycle while trim is pending", async () => {
    const feature = stubFeature();
    const updated = {
      type: "Feature",
      id: "custom-1",
      geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] },
      properties: { customLayerId: "layer-1", categoryId: "cat-1", title: "Snow" },
    };
    mockedToUpdatedCustom.mockReturnValue(updated);
    let resolveTrim: ((result: typeof updated) => void) | undefined;
    const trimStoredOutlookFeature = jest.fn(() => new Promise<typeof updated>((resolve) => { resolveTrim = resolve; }));
    const dispatch = jest.fn();
    const options = {
      currentDay: 1 as const,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      dispatch,
      trimStoredOutlookFeature: trimStoredOutlookFeature as never,
    };

    handleModifiedFeatures([feature], false, options);
    options.currentDay = 2 as never;
    options.cycleDate = "2026-07-18";
    options.cycleGeneration = 3;
    resolveTrim?.(updated);
    await flush();

    expect(dispatch).toHaveBeenCalledWith({
      type: "customForCycle",
      payload: { feature: updated, day: 1, cycleDate: "2026-07-17", cycleGeneration: 0 },
    });
  });

  test("keeps the edited custom geometry and reports a failure when trimmed output is invalid", async () => {
    const feature = stubFeature();
    const updated = {
      type: "Feature",
      id: "custom-1",
      geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] },
      properties: { customLayerId: "layer-1", categoryId: "cat-1", title: "Snow" },
    };
    const invalidTrimmed = {
      ...updated,
      geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
      properties: { ...updated.properties, extra: true },
    };
    mockedToUpdatedCustom.mockReturnValue(updated);
    const trimStoredOutlookFeature = jest.fn(async () => invalidTrimmed as never);
    const dispatch = jest.fn();

    handleModifiedFeatures([feature], false, {
      currentDay: 1,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      dispatch,
      trimStoredOutlookFeature,
    });

    await flush();

    expect(mockedUpdateCustom).toHaveBeenCalledWith({ feature: updated, day: 1, cycleDate: "2026-07-17", cycleGeneration: 0 });
    expect(dispatch).toHaveBeenCalledWith({
      type: "customForCycle",
      payload: { feature: updated, day: 1, cycleDate: "2026-07-17", cycleGeneration: 0 },
    });
    expect(mockedCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({ featureOperation: "trim-custom-edit" }),
        extra: { failedCount: 1 },
      }),
    );
  });

  test("removes a custom feature when edit trim removes all of its geometry", async () => {
    const feature = stubFeature();
    const updated = {
      type: "Feature",
      id: "custom-1",
      geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] },
      properties: { customLayerId: "layer-1", categoryId: "cat-1", title: "Snow" },
    };
    mockedToUpdatedCustom.mockReturnValue(updated);
    const trimStoredOutlookFeature = jest.fn(async () => ({ ...updated, geometry: null }) as never);
    const dispatch = jest.fn();

    handleModifiedFeatures([feature], false, {
      currentDay: 1,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      dispatch,
      trimStoredOutlookFeature,
    });

    await flush();

    expect(dispatch).toHaveBeenCalledWith({
      type: "removeCustomForCycle",
      payload: {
        layerId: "layer-1",
        featureId: "custom-1",
        day: 1,
        cycleDate: "2026-07-17",
        cycleGeneration: 0,
      },
    });
    expect(mockedUpdateCustom).not.toHaveBeenCalled();
  });
});
