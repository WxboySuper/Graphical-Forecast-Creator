/**
 * Categorical worker tests. Verify worker requests, responses, and failure handling for categorical forecast data.
 */
import { createDerivationController } from "./categoricalWorker";
import type { OutlookData } from "../types/outlooks";
import * as processing from "./autoCategoricalProcessing";

const makeFeature = (id: string): GeoJSON.Feature => ({
  type: "Feature",
  id,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  },
  properties: { outlookType: "tornado", probability: "30%" },
});

const emptyOutlooks = (): OutlookData => ({
  tornado: new Map(),
  wind: new Map(),
  hail: new Map(),
  categorical: new Map(),
});

describe("createDerivationController", () => {
  it("derives categorical features via the synchronous fallback in test environments", async () => {
    const controller = createDerivationController();
    const outlooks: OutlookData = {
      ...emptyOutlooks(),
      tornado: new Map([["30%", [makeFeature("t1")]]]),
    };

    const result = await controller.derive(1, 1, outlooks);
    expect(result.ok).toBe(true);
    expect(result.features?.length).toBeGreaterThan(0);
    controller.dispose();
  });

  it("returns an error result when derivation throws", async () => {
    const controller = createDerivationController();
    const spy = jest
      .spyOn(processing, "processDay12OutlooksToCategorical")
      .mockImplementation(() => {
        throw new Error("derivation exploded");
      });

    try {
      const result = await controller.derive(2, 1, emptyOutlooks());
      expect(result.ok).toBe(false);
      expect(result.error).toContain("derivation exploded");
    } finally {
      spy.mockRestore();
    }
    controller.dispose();
  });

  it("dispose is safe and does not break subsequent derivation in the sync fallback", async () => {
    const controller = createDerivationController();
    const outlooks: OutlookData = {
      ...emptyOutlooks(),
      tornado: new Map([["30%", [makeFeature("t1")]]]),
    };

    controller.dispose();
    const result = await controller.derive(3, 1, outlooks);
    expect(result.ok).toBe(true);
  });

  describe("worker startup failures", () => {
    type FakeWorker = {
      onmessage: ((event: MessageEvent) => void) | null;
      onerror: ((event: ErrorEvent) => void) | null;
      postMessage: jest.Mock;
      terminate: jest.Mock;
    };
    const makeFactory = () => {
      const workers: FakeWorker[] = [];
      const factory = jest.fn(() => {
        const worker: FakeWorker = {
          onmessage: null,
          onerror: null,
          postMessage: jest.fn(),
          terminate: jest.fn(),
        };
        workers.push(worker);
        return worker as never;
      });
      return { workers, factory };
    };
    const failLatest = (workers: FakeWorker[]) =>
      workers[workers.length - 1].onerror?.({} as ErrorEvent);

    it("stops recreating a worker that fails to start instead of looping forever", () => {
      const { workers, factory } = makeFactory();
      const controller = createDerivationController(factory);
      for (let i = 0; i < 40; i += 1) failLatest(workers);
      expect(factory.mock.calls.length).toBe(4);
      controller.dispose();
    });

    it("reports the existing worker-unavailable error once the limit is reached", async () => {
      const { workers, factory } = makeFactory();
      const controller = createDerivationController(factory);
      for (let i = 0; i < 40; i += 1) failLatest(workers);
      const calls = factory.mock.calls.length;
      const result = await controller.derive(9, 1, emptyOutlooks());
      expect(result.ok).toBe(false);
      expect(result.error).toBe("Auto-categorical worker unavailable.");
      expect(factory.mock.calls.length).toBe(calls);
      controller.dispose();
    });

    it("keeps replacing a worker after an isolated failure when it later works", () => {
      const { workers, factory } = makeFactory();
      const controller = createDerivationController(factory);
      for (let round = 0; round < 6; round += 1) {
        failLatest(workers);
        workers[workers.length - 1].onmessage?.({
          data: { requestId: 0, ok: true, features: [] },
        } as MessageEvent);
      }
      expect(workers[workers.length - 1].terminate).not.toHaveBeenCalled();
      expect(factory.mock.calls.length).toBe(7);
      controller.dispose();
    });

    describe("recovery after the restart budget is used", () => {
      const COOLDOWN_MS = 30_000;
      beforeEach(() => {
        jest.useFakeTimers();
      });
      afterEach(() => {
        jest.useRealTimers();
      });

      const exhaustBudget = (workers: FakeWorker[]) => {
        for (let i = 0; i < 40; i += 1) failLatest(workers);
      };
      const answerLatest = (workers: FakeWorker[], requestId: number) =>
        workers[workers.length - 1].onmessage?.({
          data: { requestId, ok: true, features: [] },
        } as MessageEvent);

      it("does not create a worker during the cooldown, so a burst of edits cannot loop", async () => {
        const { workers, factory } = makeFactory();
        const controller = createDerivationController(factory);
        exhaustBudget(workers);
        const calls = factory.mock.calls.length;

        jest.advanceTimersByTime(COOLDOWN_MS - 1);
        for (let i = 0; i < 10; i += 1) {
          const result = await controller.derive(20 + i, 1, emptyOutlooks());
          expect(result.error).toBe("Auto-categorical worker unavailable.");
        }
        expect(factory.mock.calls.length).toBe(calls);
        controller.dispose();
      });

      it("gives one user-triggered derive a fresh worker after the cooldown, without a reload", async () => {
        const { workers, factory } = makeFactory();
        const controller = createDerivationController(factory);
        exhaustBudget(workers);
        const calls = factory.mock.calls.length;

        jest.advanceTimersByTime(COOLDOWN_MS);
        const pendingResult = controller.derive(30, 1, emptyOutlooks());

        expect(factory.mock.calls.length).toBe(calls + 1);
        const recovered = workers[workers.length - 1];
        expect(recovered.postMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: 30 }));
        answerLatest(workers, 30);
        await expect(pendingResult).resolves.toEqual({ ok: true, features: [] });
        controller.dispose();
      });

      it("grants the recovered worker a fresh restart budget", () => {
        const { workers, factory } = makeFactory();
        const controller = createDerivationController(factory);
        exhaustBudget(workers);
        jest.advanceTimersByTime(COOLDOWN_MS);
        void controller.derive(30, 1, emptyOutlooks());
        const calls = factory.mock.calls.length;

        // Three restarts are allowed again, then the worker stops once more.
        for (let i = 0; i < 3; i += 1) failLatest(workers);
        expect(factory.mock.calls.length).toBe(calls + 3);
        failLatest(workers);
        expect(factory.mock.calls.length).toBe(calls + 3);
        controller.dispose();
      });

      it("spaces each recovery by a full cooldown from the moment the budget runs out again", async () => {
        const { workers, factory } = makeFactory();
        const controller = createDerivationController(factory);
        exhaustBudget(workers);
        jest.advanceTimersByTime(COOLDOWN_MS);
        void controller.derive(30, 1, emptyOutlooks());
        for (let i = 0; i < 4; i += 1) failLatest(workers);
        const calls = factory.mock.calls.length;

        jest.advanceTimersByTime(COOLDOWN_MS - 1);
        expect((await controller.derive(31, 1, emptyOutlooks())).error).toBe(
          "Auto-categorical worker unavailable.",
        );
        expect(factory.mock.calls.length).toBe(calls);

        jest.advanceTimersByTime(1);
        void controller.derive(32, 1, emptyOutlooks());
        expect(factory.mock.calls.length).toBe(calls + 1);
        controller.dispose();
      });

      it("does not recover after dispose", async () => {
        const { workers, factory } = makeFactory();
        const controller = createDerivationController(factory);
        exhaustBudget(workers);
        const calls = factory.mock.calls.length;

        controller.dispose();
        jest.advanceTimersByTime(COOLDOWN_MS * 10);
        const result = await controller.derive(40, 1, emptyOutlooks());
        expect(result.ok).toBe(false);
        expect(factory.mock.calls.length).toBe(calls);
      });
    });
  });
});
