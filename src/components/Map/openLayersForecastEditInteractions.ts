/**
 * File: src/components/Map/openLayersForecastEditInteractions.ts
 * Purpose: Defines OpenLayers edit interactions for modifying forecast features and geometry.
 */

import type OLMap from "ol/Map";
import type OLFeature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import { Modify, Snap } from "ol/interaction";
import type VectorSource from "ol/source/Vector";
import { altKeyOnly, shiftKeyOnly, singleClick } from "ol/events/condition";

import { matchesPrecisionEditTier } from "./precisionPolygonEditing";
import { getCustomFeatureIdentity } from "./openLayersMapStyles";

export type ForecastEditInteractions = {
  modify: Modify;
  catModify: Modify;
  snap: Snap;
  catSnap: Snap;
  ghostSnap: Snap;
  /**
   * Rebuilds `modify` and `catModify` so their editable feature index matches the
   * current filter inputs. Call after the active tier, probability, custom mode or
   * custom category changes. Updates `modify` and `catModify` in place.
   */
  refreshFilters: () => void;
};

type ModifyEndHandler = (features: OLFeature<Geometry>[], isCategorical: boolean) => void;

export type ForecastEditGetters = {
  isCustomMode: () => boolean;
  activeCustomCategoryId: () => string | undefined;
  activeOutlookType: () => string;
  activeProbability: () => string;
};

/** Allows vertex deletion only on a single Alt-click or Shift-click. */
export const forecastVertexDeleteCondition = (event: Parameters<typeof singleClick>[0]): boolean =>
  singleClick(event) && (altKeyOnly(event) || shiftKeyOnly(event));

/** Matches editable standard/custom features against the active outlook tier. */
export const createForecastModifyFilter =
  ({ isCustomMode, activeCustomCategoryId, activeOutlookType, activeProbability }: ForecastEditGetters) =>
  (feature: OLFeature<Geometry>): boolean => {
    const customIdentity = getCustomFeatureIdentity(feature);
    if (customIdentity) {
      return isCustomMode() && customIdentity.categoryId === activeCustomCategoryId();
    }
    return matchesPrecisionEditTier(feature, activeOutlookType(), activeProbability());
  };

/** Matches editable categorical features, excluding auto-generated polygons. */
export const createCategoricalModifyFilter =
  ({ activeProbability }: Pick<ForecastEditGetters, "activeProbability">) =>
  (feature: OLFeature<Geometry>): boolean => {
    if (feature.get("derivedFrom") === "auto-generated") return false;
    return matchesPrecisionEditTier(feature, "categorical", activeProbability());
  };

/**
 * Replaces a Modify interaction with a fresh one at the same map position.
 * OpenLayers builds Modify's editable index when a feature is added or changes, so
 * a filter that reads changed state needs a new instance to see that state.
 * Returns `previous` unchanged when it is no longer on the map (the map was torn down).
 */
const replaceModify = (
  map: OLMap,
  previous: Modify,
  create: () => Modify,
): Modify => {
  const interactions = map.getInteractions();
  const position = interactions.getArray().indexOf(previous);
  if (position < 0) return previous;
  const wasActive = previous.getActive();
  map.removeInteraction(previous);
  previous.dispose();
  const next = create();
  next.setActive(wasActive);
  interactions.insertAt(position, next);
  return next;
};

/** Registers forecast editing and snapping interactions on the map. */
export const registerForecastEditInteractions = ({
  map,
  vectorSource,
  catSource,
  ghostSource,
  isCustomMode,
  activeCustomCategoryId,
  activeOutlookType,
  activeProbability,
  onModifyEnd,
}: {
  map: OLMap;
  vectorSource: VectorSource;
  catSource: VectorSource;
  ghostSource: VectorSource;
  isCustomMode: () => boolean;
  activeCustomCategoryId: () => string | undefined;
  activeOutlookType: () => string;
  activeProbability: () => string;
  onModifyEnd: ModifyEndHandler;
}): ForecastEditInteractions => {
  const deleteCondition = forecastVertexDeleteCondition;
  const modifyFilter = createForecastModifyFilter({
    isCustomMode,
    activeCustomCategoryId,
    activeOutlookType,
    activeProbability,
  });
  const categoricalModifyFilter = createCategoricalModifyFilter({ activeProbability });
  const createModify = (
    source: VectorSource,
    filter: typeof modifyFilter,
    isCategorical: boolean,
  ): Modify => {
    const modify = new Modify({ source, filter, deleteCondition });
    modify.on("modifyend", (event) => onModifyEnd(event.features.getArray(), isCategorical));
    return modify;
  };

  const modify = createModify(vectorSource, modifyFilter, false);
  const catModify = createModify(catSource, categoricalModifyFilter, true);
  const snap = new Snap({ source: vectorSource });
  const catSnap = new Snap({ source: catSource });
  const ghostSnap = new Snap({ source: ghostSource });
  map.addInteraction(modify);
  map.addInteraction(catModify);
  map.addInteraction(snap);
  map.addInteraction(catSnap);
  map.addInteraction(ghostSnap);

  const interactions: ForecastEditInteractions = {
    modify,
    catModify,
    snap,
    catSnap,
    ghostSnap,
    refreshFilters: () => {
      interactions.modify = replaceModify(map, interactions.modify, () =>
        createModify(vectorSource, modifyFilter, false));
      interactions.catModify = replaceModify(map, interactions.catModify, () =>
        createModify(catSource, categoricalModifyFilter, true));
    },
  };
  return interactions;
};
