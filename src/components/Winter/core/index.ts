/**
 * Public Winter core surface. A layout owns only its chrome and imports the
 * data model, persistence, undo/redo controller, export helpers, map overlay
 * components, and dialogs from here.
 */
export * from './winterTypes';
export * from './winterModel';
export * from './winterPersistence';
export * from './winterExport';
export * from './useWinterForecast';
export { useWinterHistory, type WinterAreaHistoryController } from './useWinterHistory';
// Load WinterMap dynamically from a layout so its OpenLayers chunk stays outside the route's eager closure.
export { centerBoxPolygon } from './mapBox';
export type { WinterMapProps } from './WinterMap';
export { WinterToolbar, type WinterToolbarProps } from './WinterToolbar';
export { WinterLegend } from './WinterLegend';
export { WinterCompare, type WinterCompareProps } from './WinterCompare';
export {
  WinterSaveDialog,
  WinterExportDialog,
  type WinterSaveDialogProps,
  type WinterExportDialogProps,
} from './WinterDialogs';
