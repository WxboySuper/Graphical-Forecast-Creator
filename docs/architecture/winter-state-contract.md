# Winter forecast state contract

Winter keeps its editable forecast in `WinterForecast`. The persisted envelope remains `{ schemaVersion, workspaceId: 'winter', forecast }`, so version 1 saves continue to load and newly added editor state does not enter local or cloud payloads.

`winterSlice` holds the forecast together with in-memory `past` and `future` snapshots of only `layers` and `areas`. Layer, category, and polygon area actions record an undo step. Undo and redo restore those editable collections while keeping windows, timeline entries, discussion, and units as they currently stand. A new layer, category, or area edit after undo clears the redo path; an unrelated edit does not change drawing history. Rapid area category edits that share a coalesce key stay in the previous undo step. No-op bulk replacements do not add history or clear redo. History is capped at 100 snapshots and resets when a forecast is restored or reset.

Layers remain in user order in the `layers` array. Categories belong to their layer, and polygon areas remain in the top-level `areas` array with `layerId` references. Removing a layer or category does not rewrite those references. This preserves the existing contract that saved stale references load and leaves cleanup to an editor.

`selectWinterAreasForLayer` memoizes filtered results by the current areas array and layer ID. Missing layer categories use one shared empty array, so repeated selector calls with unchanged state keep the same reference.

Persistence checks the shape and finite numeric values. It does not constrain category ranges, threshold values, ordering, overlaps, or gaps. Those values belong to the forecaster.

The Winter workspace controller projects `winterSlice` layers and areas into the existing editor document shape. Editor-only values (active window and layer, active category, free-text threshold label, title, windows, timeline, and discussion) stay out of the slice until #1918. On restore, a stored envelope wins when its layers and areas match the legacy draft; when they differ, the newer legacy draft wins and refreshes the envelope. A legacy draft migrates into the slice when no envelope is stored. Stored-only fields and MultiPolygon areas are preserved when the editor maps layers and areas back into the slice. Areas with a null window link stay unlinked, remain visible on the map, and keep their null link when edited.
