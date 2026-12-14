import type { Geometry } from "geojson";
import { describeInvalidGeometry } from "./invalidGeometryCause";

const closed = [[0, 0], [1, 0], [1, 1], [0, 0]];

describe("describeInvalidGeometry", () => {
  test.each<[string, Geometry | null]>([
    ["missing-geometry", null],
    ["empty-coordinates", { type: "Polygon", coordinates: [] }],
    ["bad-position", { type: "Polygon", coordinates: [[[0, 0], [Number.NaN, 0], [1, 1], [0, 0]]] }],
    ["bad-position", { type: "Polygon", coordinates: [[[0, 90], [1, 0], [1, 1], [0, 90]]] }],
    ["short-ring", { type: "MultiPolygon", coordinates: [[closed], [[[2, 2], [3, 2], [2, 2]]]] }],
    ["unclosed-ring", { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }],
    ["unreadable", { type: "Polygon", coordinates: [closed] }],
  ])("names %s", (cause, geometry) => {
    expect(describeInvalidGeometry(geometry).cause).toBe(cause);
  });
});
