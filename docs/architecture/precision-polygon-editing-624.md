# Precision polygon editing (#624)

Integrated polygon vertex editing for forecast mode.

## Behavior

Vertex editing uses the existing Pan mode and outlook-panel tier selection — no separate precision-edit UI.

| Action | How |
|--------|-----|
| Reshape polygon | Pan mode → drag vertex handles on the **selected** probability, CIG, or custom category |
| Remove vertex | Alt or Shift + click a vertex handle |
| Delete whole polygon | Delete mode → click polygon |
| Independent CIG vs probability | Select the tier in the outlook panel (or custom category) before editing; `Modify` filters to that tier |

## Implementation

- `openLayersForecastEditInteractions.ts` — `Modify` filter matches `drawingState.activeProbability` or active custom category. OpenLayers only applies the filter when a feature is added or changes, so `refreshFilters()` rebuilds both `Modify` interactions; `OpenLayersForecastMap.tsx` calls it when tier, probability, outlook type, custom mode or category changes. Vertex `deleteCondition`; one-line Pan help on map toolbar
- `OpenLayersForecastMap.tsx` handles `modifyend` through `handleModifiedFeatures` and dispatches `updateFeaturesBatch` for outlook geometry.
- `forecastSlice.ts` — `updateFeaturesBatch` reducer

## Notes

- Auto-generated categorical polygons remain read-only on the categorical layer.
- Coincident vertices across tiers no longer co-move when only one tier is selected.
