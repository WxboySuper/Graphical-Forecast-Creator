import Feature from "ol/Feature";
import GeoJSON from "ol/format/GeoJSON";
import Polygon from "ol/geom/Polygon";
import MultiPolygon from "ol/geom/MultiPolygon";
import Point from "ol/geom/Point";
import type Geometry from "ol/geom/Geometry";
import type { MultiPolygon as GeoJsonMultiPolygon, Polygon as GeoJsonPolygon } from "geojson";
import { captureException } from "@sentry/react";
import {
  CUSTOM_PRODUCTS_SCHEMA_VERSION,
  type CustomCategoryId,
  type CustomCategoryTemplate,
  type CustomPolygonFeature,
  type OneOffCustomLayer,
} from "../../types/customProducts";
import { asCustomLayerId } from "../../lib/customProducts";
import { configureStore } from "@reduxjs/toolkit";
import forecastReducer, {
  addCustomFeatureForCycle,
  setActiveOutlookType,
  setActiveProbability,
  setForecastDay,
} from "../../store/forecastSlice";
import type { Probability } from "../../types/outlooks";
import type { LandMaskStrategy } from "../../utils/outlookPolygonMasking/types";
import { handleForecastDrawEnd, type DrawnFeatureHandlerOptions } from "./openLayersForecastDrawHandlers";

jest.mock("@sentry/react", () => ({ captureException: jest.fn() }));

const flush = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

const polygonFeature = () => new Feature({
  geometry: new Polygon([[[0, 0], [10, 0], [10, 10], [0, 0]]]),
});

const pointFeature = () => new Feature({
  geometry: new Point([0, 0]),
});

const customCategory: CustomCategoryTemplate = {
  id: "cat-1" as CustomCategoryId,
  label: "Heavy snow",
  order: 0,
  style: {
    fillColor: "#22c55e",
    fillOpacity: 0.5,
    strokeColor: "#111827",
    strokeOpacity: 1,
    strokeWidth: 2,
    hatch: "none",
  },
};

const customLayer: OneOffCustomLayer = {
  schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
  id: asCustomLayerId("layer-1"),
  label: "Winter impacts",
  order: 0,
  categories: [customCategory],
  features: [],
  createdAt: "2026-07-17T12:00:00.000Z",
  updatedAt: "2026-07-17T12:00:00.000Z",
};

type DrawOptions = DrawnFeatureHandlerOptions;

const baseOptions = (overrides: Partial<DrawOptions> = {}): DrawOptions & {
  dispatch: jest.Mock;
  trimGeometryForAutoDraw: jest.Mock;
} => {
  const dispatch = jest.fn();
  const trimGeometryForAutoDraw = jest.fn(async (geometry: GeoJsonPolygon | GeoJsonMultiPolygon) => geometry);
  return {
    currentDay: 1,
    activeOutlookType: "tornado",
    activeProbability: "2%",
    isSignificant: false,
    customMode: false,
    activeCustomLayer: undefined,
    activeCustomCategory: undefined,
    trimGeometryForAutoDraw,
    trimStrategy: "us-states-union",
    trimAutoOnDraw: true,
    trimPreviewOnly: false,
    cycleDate: "2026-07-17",
    cycleGeneration: 0,
    dispatch,
    ...overrides,
    } as DrawOptions & { dispatch: jest.Mock; trimGeometryForAutoDraw: jest.Mock };
};

const polygonRing: number[][][] = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];

describe("handleForecastDrawEnd", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("trims a drawn polygon and dispatches it for the current day", async () => {
    const options = baseOptions({ currentDay: 2 });
    const trimmed: GeoJsonPolygon = {
      type: "Polygon",
      coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, -1]]],
    };
    options.trimGeometryForAutoDraw.mockResolvedValue(trimmed);

    handleForecastDrawEnd({ feature: polygonFeature() as Feature<Geometry> }, options);
    await flush();

    expect(options.trimGeometryForAutoDraw).toHaveBeenCalledTimes(1);
    expect(options.dispatch).toHaveBeenCalledTimes(1);
    const action = options.dispatch.mock.calls[0][0] as { payload: { day: number; feature: { geometry: unknown; properties: Record<string, unknown> } } };
    expect(action.payload.day).toBe(2);
    expect(action.payload.feature.geometry).toBe(trimmed);
    expect(action.payload.feature.properties).toMatchObject({
      outlookType: "tornado",
      probability: "2%",
      isSignificant: false,
    });
  });

  test("rejects non-polygon geometry without trimming or dispatching", async () => {
    const options = baseOptions();
    handleForecastDrawEnd({ feature: pointFeature() as Feature<Geometry> }, options);
    await flush();

    expect(options.trimGeometryForAutoDraw).not.toHaveBeenCalled();
    expect(options.dispatch).not.toHaveBeenCalled();
  });

  test("trims a custom feature before dispatching it", async () => {
    const options = baseOptions({
      customMode: true,
      activeCustomLayer: customLayer,
      activeCustomCategory: customCategory,
    });
    const drawn = polygonFeature() as Feature<Geometry>;
    const expectedGeometry = new GeoJSON().writeGeometryObject(drawn.getGeometry()!, {
      dataProjection: "EPSG:4326",
      featureProjection: "EPSG:3857",
    });
    const trimmedGeometry: GeoJsonPolygon = {
      type: "Polygon",
      coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
    };
    options.trimGeometryForAutoDraw.mockResolvedValue(trimmedGeometry);

    handleForecastDrawEnd({ feature: drawn }, options);
    await flush();

    expect(options.trimGeometryForAutoDraw).toHaveBeenCalledWith(
      expectedGeometry,
      options.trimStrategy,
      options.trimAutoOnDraw,
      options.trimPreviewOnly,
    );
    expect(options.dispatch).toHaveBeenCalledTimes(1);
    const action = options.dispatch.mock.calls[0][0] as ReturnType<typeof addCustomFeatureForCycle>;
    expect(action.type).toBe(addCustomFeatureForCycle.type);
    const payload = action.payload.feature as CustomPolygonFeature;
    expect(payload.type).toBe("Feature");
    expect(typeof payload.id).toBe("string");
    expect(payload.geometry).toEqual(trimmedGeometry);
    expect(payload.geometry.type).toBe("Polygon");
    expect(payload.properties).toMatchObject({
      customLayerId: customLayer.id,
      categoryId: customCategory.id,
      title: customCategory.label,
    });
  });

  test("keeps a custom feature's geometry when trim output exceeds custom limits", async () => {
    const options = baseOptions({
      customMode: true,
      activeCustomLayer: customLayer,
      activeCustomCategory: customCategory,
    });
    const drawn = polygonFeature() as Feature<Geometry>;
    const expectedGeometry = new GeoJSON().writeGeometryObject(drawn.getGeometry()!, {
      dataProjection: "EPSG:4326",
      featureProjection: "EPSG:3857",
    });
    const invalidGeometry: GeoJsonMultiPolygon = {
      type: "MultiPolygon",
      coordinates: Array.from({ length: 33 }, () => polygonRing),
    };
    options.trimGeometryForAutoDraw.mockResolvedValue(invalidGeometry);

    handleForecastDrawEnd({ feature: drawn }, options);
    await flush();

    const action = options.dispatch.mock.calls[0]?.[0] as ReturnType<typeof addCustomFeatureForCycle>;
    expect(action.payload.feature.geometry).toEqual(expectedGeometry);
    expect(captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({ featureOperation: "trim-custom-draw" }),
        extra: { failedCount: 1 },
      }),
    );
  });

  test("keeps a custom draw on its original day and cycle while trim is pending", async () => {
    const options = baseOptions({
      currentDay: 1,
      customMode: true,
      activeCustomLayer: customLayer,
      activeCustomCategory: customCategory,
    });
    let resolveTrim: ((geometry: GeoJsonPolygon) => void) | undefined;
    options.trimGeometryForAutoDraw.mockImplementation(() => new Promise((resolve) => {
      resolveTrim = resolve;
    }));

    handleForecastDrawEnd({ feature: polygonFeature() as Feature<Geometry> }, options);
    options.currentDay = 2;
    options.cycleDate = "2026-07-18";
    options.cycleGeneration = 3;
    resolveTrim?.({ type: "Polygon", coordinates: polygonRing });
    await flush();

    const action = options.dispatch.mock.calls[0]?.[0] as { payload: Record<string, unknown> };
    expect(action.payload).toMatchObject({
      day: 1,
      cycleDate: "2026-07-17",
      cycleGeneration: 0,
      feature: { properties: { customLayerId: customLayer.id } },
    });
  });

  test("does nothing when trim removes the geometry", async () => {
    const options = baseOptions();
    options.trimGeometryForAutoDraw.mockResolvedValue(null);
    handleForecastDrawEnd({ feature: polygonFeature() as Feature<Geometry> }, options);
    await flush();

    expect(options.dispatch).not.toHaveBeenCalled();
  });

  test("does nothing when the drawn feature has no geometry", async () => {
    const options = baseOptions();
    handleForecastDrawEnd({ feature: new Feature() as Feature<Geometry> }, options);
    await flush();

    expect(options.trimGeometryForAutoDraw).not.toHaveBeenCalled();
    expect(options.dispatch).not.toHaveBeenCalled();
  });

  test("reports trim failures to Sentry without dispatching", async () => {
    const options = baseOptions();
    options.trimGeometryForAutoDraw.mockRejectedValue(new Error("trim failed"));
    handleForecastDrawEnd({ feature: polygonFeature() as Feature<Geometry> }, options);
    await flush();

    expect(options.dispatch).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  test("trims a custom feature for MultiPolygon draws in custom mode", async () => {
    const options = baseOptions({
      customMode: true,
      activeCustomLayer: customLayer,
      activeCustomCategory: customCategory,
    });
    const feature = new Feature<Geometry>({ geometry: new MultiPolygon([polygonRing]) });
    const trimmed: GeoJsonPolygon = {
      type: "Polygon",
      coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
    };
    options.trimGeometryForAutoDraw.mockResolvedValue(trimmed);

    handleForecastDrawEnd({ feature }, options);
    await flush();

    expect(options.dispatch).toHaveBeenCalledTimes(1);
    const action = options.dispatch.mock.calls[0][0] as { payload: { feature: { geometry: { type: string } } } };
    expect(action.payload.feature.geometry).toEqual(trimmed);
    expect(options.trimGeometryForAutoDraw).toHaveBeenCalledTimes(1);
  });

  test("dispatches an outlook feature for MultiPolygon draws in forecast mode", async () => {
    const options = baseOptions();
    const feature = new Feature<Geometry>({ geometry: new MultiPolygon([polygonRing]) });

    handleForecastDrawEnd({ feature }, options);
    await flush();

    expect(options.dispatch).toHaveBeenCalledTimes(1);
    const action = options.dispatch.mock.calls[0][0] as { payload: { feature: { geometry: { type: string } } } };
    expect(action.payload.feature.geometry.type).toBe("MultiPolygon");
  });
});

describe("handleForecastDrawEnd with a day change during trimming", () => {
  test("a significant polygon drawn on Day 1 keeps its significance when the day switches to Day 4 before trimming resolves", async () => {
    const store = configureStore({
      reducer: { forecast: forecastReducer },
      middleware: (getDefaultMiddleware) => getDefaultMiddleware({
        serializableCheck: false,
        immutableCheck: false,
      }),
    });
    store.dispatch(setForecastDay(1));
    store.dispatch(setActiveOutlookType("tornado"));
    // "#" marks a significant probability; the app passes it through this string.
    store.dispatch(setActiveProbability("10%#" as Probability));
    expect(store.getState().forecast.drawingState.isSignificant).toBe(true);

    let resolveTrim: (() => void) | undefined;
    const trimGeometryForAutoDraw = jest.fn((
      geometry: GeoJsonPolygon | GeoJsonMultiPolygon,
      _strategy: LandMaskStrategy,
      _autoOnDraw: boolean,
      _previewOnly: boolean,
    ) => new Promise<GeoJsonPolygon | GeoJsonMultiPolygon | null>((resolve) => {
      resolveTrim = () => resolve(geometry);
    }));

    handleForecastDrawEnd({ feature: polygonFeature() }, baseOptions({
      currentDay: 1,
      activeOutlookType: "tornado",
      activeProbability: "10%#",
      isSignificant: true,
      trimGeometryForAutoDraw,
      dispatch: store.dispatch,
    }));

    // Switching to Day 4 resets the drawing state; tornado is not allowed there.
    store.dispatch(setForecastDay(4));
    expect(store.getState().forecast.drawingState.isSignificant).toBe(false);

    resolveTrim?.();
    await flush();

    const day1Tornado = store.getState().forecast.forecastCycle.days[1]?.data.tornado;
    const saved = day1Tornado?.get("10%") ?? [];
    expect(saved).toHaveLength(1);
    expect(saved[0].properties?.isSignificant).toBe(true);
  });
});
