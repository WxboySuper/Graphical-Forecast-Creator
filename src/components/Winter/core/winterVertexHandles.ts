/**
 * Property that marks a Winter vertex-edit interaction. The map export reads the
 * mark to switch these handles off during capture without importing OpenLayers'
 * Modify class, which would pull the map library into the Winter route's eager bundle.
 */
export const WINTER_VERTEX_HANDLE_KEY = 'winterVertexHandles';
