/**
 * Starter states and helper constructors for the Winter workspace.
 * Sample data models a realistic multi-window US winter storm with an overlap
 * and a gap across time windows, plus custom categories with overlaps/gaps.
 */
import type { WinterForecastState, WinterLayer, WinterLayerMode, WinterLayerType, WinterWindow } from './winterTypes';

export const createWinterId = (prefix: string): string =>
  `${prefix}-${globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10)}`;

export const createEmptyWinterState = (units: WinterForecastState['units'] = 'us'): WinterForecastState => ({
  units,
  activeWindowId: null,
  windows: [],
  timeline: [],
  discussion: '',
  subscriptionState: 'active',
  cloudLibrary: [
    { id: 'cloud-1', name: 'Midwest–Northeast Winter Storm (v2)', updatedAt: 'Today, 14:12' },
    { id: 'cloud-2', name: 'Jan Lake-Effect Case Study', updatedAt: 'Dec 08, 19:40' },
  ],
});

export const createStarterLayer = (
  name: string,
  type: WinterLayerType,
  mode: WinterLayerMode,
): WinterLayer => {
  const cat1 = createWinterId('cat');
  const cat2 = createWinterId('cat');
  const isIce = type === 'ice';
  const isProb = mode === 'probabilistic';
  const categories = isProb
    ? [
        { id: cat1, label: 'Low Chance', color: isIce ? '#f0abfc' : '#7dd3fc', min: '10', max: '40' },
        { id: cat2, label: 'High Chance', color: isIce ? '#a21caf' : '#0369a1', min: '40', max: '80' },
      ]
    : [
        { id: cat1, label: isIce ? 'Light Glaze' : 'Light', color: isIce ? '#f0abfc' : '#93c5fd', min: isIce ? '0.05' : '1', max: isIce ? '0.15' : '3' },
        { id: cat2, label: isIce ? 'Advisory Ice' : 'Moderate', color: isIce ? '#c026d3' : '#2563eb', min: isIce ? '0.15' : '3', max: isIce ? '0.35' : '6' },
      ];

  return {
    id: createWinterId('layer'),
    name,
    type,
    mode,
    visible: true,
    activeCategoryId: cat1,
    categories,
    polygons: [],
  };
};

export const createStarterWindow = (
  name: string,
  kind: WinterWindow['kind'],
  span: string,
): WinterWindow => {
  const layer = createStarterLayer('Snowfall', 'snow', 'categorical');
  return {
    id: createWinterId('win'),
    name,
    kind,
    span,
    activeLayerId: layer.id,
    layers: [layer],
  };
};

export const createSampleWinterState = (units: WinterForecastState['units'] = 'us'): WinterForecastState => ({
  units,
  activeWindowId: 'win-2',
  subscriptionState: 'active',
  cloudLibrary: [
    { id: 'cloud-1', name: 'Midwest–Northeast Winter Storm (v2)', updatedAt: 'Today, 14:12' },
    { id: 'cloud-2', name: 'Jan Lake-Effect Case Study', updatedAt: 'Dec 08, 19:40' },
    { id: 'cloud-3', name: 'Appalachian Ice Event', updatedAt: 'Nov 29, 08:15' },
  ],
  discussion: [
    '## Synopsis',
    'Strong Miller-B surface transfer develops Friday evening along the Mid-Atlantic coast while initial overrunning snow lifts across the Corn Belt.',
    '',
    '## P-Type & Thermal Profile',
    '850mb 0°C line edges into central IN/OH and the I-95 fall line early Saturday, creating a narrow freezing-rain corridor before dynamic cooling flips interior valleys back to heavy snow.',
    '',
    '## Uncertainty & Bust Scenarios',
    'If the coastal low closes off 60 miles farther east, the 10–18" axis shifts toward eastern New England.',
  ].join('\n'),
  timeline: [
    { id: 'tl-1', time: 'Fri 14Z', windowId: 'win-1', note: 'Isentropic lift overspreads IA into southern WI with 12:1 snow ratios.' },
    { id: 'tl-2', time: 'Fri 22Z', windowId: 'win-1', note: 'Shallow warm nose lifts into central IL/IN; freezing rain glaze develops.' },
    { id: 'tl-3', time: 'Sat 04Z', windowId: 'win-2', note: 'Coastal low deepens off Delmarva; intense FGEN snow band pivots over PA/NY.' },
    { id: 'tl-4', time: 'Sat 15Z', windowId: null, note: 'Dry slot briefly cuts snowfall rates across the coastal plain.' },
    { id: 'tl-5', time: 'Sun 09Z', windowId: 'win-3', note: 'NW cold-air advection triggers lake-effect plumes off Erie and Ontario.' },
  ],
  windows: [
    {
      id: 'win-1',
      name: 'Opening Overrunning',
      kind: 'period',
      span: 'Fri 12Z – Sat 00Z',
      activeLayerId: 'l-w1-snow',
      layers: [
        {
          id: 'l-w1-snow',
          name: 'Overrunning Snowfall',
          type: 'snow',
          mode: 'categorical',
          visible: true,
          activeCategoryId: 'cat-w1-s2',
          categories: [
            { id: 'cat-w1-s1', label: 'Light Snow', color: '#93c5fd', min: '1', max: '3' },
            { id: 'cat-w1-s2', label: 'Moderate Swath', color: '#3b82f6', min: '3', max: '6' },
            { id: 'cat-w1-s3', label: 'Banded Core', color: '#1d4ed8', min: '6', max: '9' },
          ],
          polygons: [
            {
              id: 'poly-w1-s1',
              categoryId: 'cat-w1-s1',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-94.5, 42.6], [-88.2, 43.2], [-83.0, 42.4], [-81.5, 40.5], [-85.5, 39.8], [-93.5, 40.6], [-94.5, 42.6]]],
              },
            },
            {
              id: 'poly-w1-s2',
              categoryId: 'cat-w1-s2',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-92.5, 42.1], [-87.5, 42.5], [-84.5, 41.8], [-85.5, 40.7], [-91.6, 41.0], [-92.5, 42.1]]],
              },
            },
          ],
        },
        {
          id: 'l-w1-ice',
          name: 'Freezing Rain Glaze',
          type: 'ice',
          mode: 'categorical',
          visible: true,
          activeCategoryId: 'cat-w1-i1',
          categories: [
            { id: 'cat-w1-i1', label: 'Light Glaze', color: '#f0abfc', min: '0.05', max: '0.15' },
            { id: 'cat-w1-i2', label: 'Advisory Ice', color: '#c026d3', min: '0.15', max: '0.35' },
          ],
          polygons: [
            {
              id: 'poly-w1-i1',
              categoryId: 'cat-w1-i1',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-90.2, 40.2], [-84.2, 40.4], [-81.8, 39.6], [-83.4, 38.6], [-89.4, 39.0], [-90.2, 40.2]]],
              },
            },
          ],
        },
        {
          id: 'l-w1-prob',
          name: '4"+ Snow Probability',
          type: 'snow',
          mode: 'probabilistic',
          visible: false,
          activeCategoryId: 'cat-w1-p2',
          categories: [
            { id: 'cat-w1-p1', label: 'Low', color: '#bae6fd', min: '15', max: '40' },
            { id: 'cat-w1-p2', label: 'High', color: '#0284c7', min: '40', max: '80' },
          ],
          polygons: [
            {
              id: 'poly-w1-p1',
              categoryId: 'cat-w1-p2',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-91.4, 42.0], [-86.2, 42.2], [-85.4, 41.0], [-90.5, 41.0], [-91.4, 42.0]]],
              },
            },
          ],
        },
      ],
    },
    {
      id: 'win-2',
      name: 'Main Coastal Low',
      kind: 'event',
      span: 'Fri 18Z – Sat 18Z',
      activeLayerId: 'l-w2-snow',
      layers: [
        {
          id: 'l-w2-snow',
          name: 'Storm Total Snow',
          type: 'snow',
          mode: 'categorical',
          visible: true,
          activeCategoryId: 'cat-w2-s3',
          categories: [
            { id: 'cat-w2-s1', label: 'Coating', color: '#bae6fd', min: '1', max: '3' },
            { id: 'cat-w2-s2', label: 'Solid Accum', color: '#60a5fa', min: '3', max: '6' },
            { id: 'cat-w2-s3', label: 'Warning Band', color: '#2563eb', min: '6', max: '12' },
            { id: 'cat-w2-s4', label: 'Jackpot Axis', color: '#6d28d9', min: '10', max: '18' },
          ],
          polygons: [
            {
              id: 'poly-w2-snow-1',
              categoryId: 'cat-w2-s1',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-80.2, 40.4], [-74.8, 41.4], [-70.2, 43.4], [-68.0, 45.4], [-67.4, 43.6], [-71.8, 41.0], [-76.8, 38.8], [-80.2, 39.2], [-80.2, 40.4]]],
              },
            },
            {
              id: 'poly-w2-snow-2',
              categoryId: 'cat-w2-s2',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-79.0, 40.8], [-74.2, 42.2], [-69.8, 44.2], [-68.4, 44.8], [-69.2, 43.0], [-73.4, 41.2], [-77.8, 39.8], [-79.0, 40.8]]],
              },
            },
            {
              id: 'poly-w2-snow-3',
              categoryId: 'cat-w2-s3',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-77.6, 41.2], [-73.4, 42.8], [-70.4, 44.2], [-69.6, 43.2], [-72.8, 41.6], [-76.8, 40.6], [-77.6, 41.2]]],
              },
            },
            {
              id: 'poly-w2-snow-4',
              categoryId: 'cat-w2-s4',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-75.2, 42.4], [-72.0, 43.8], [-71.0, 43.0], [-74.0, 41.8], [-75.2, 42.4]]],
              },
            },
          ],
        },
        {
          id: 'l-w2-ice',
          name: 'Fall-Line Ice Risk',
          type: 'ice',
          mode: 'categorical',
          visible: true,
          activeCategoryId: 'cat-w2-i1',
          categories: [
            { id: 'cat-w2-i1', label: 'Glaze', color: '#f0abfc', min: '0.05', max: '0.15' },
            { id: 'cat-w2-i2', label: 'Damaging Ice', color: '#a21caf', min: '0.25', max: '0.50' },
          ],
          polygons: [
            {
              id: 'poly-w2-ice-1',
              categoryId: 'cat-w2-i1',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-78.4, 39.2], [-75.0, 40.2], [-73.2, 41.0], [-73.6, 40.2], [-76.6, 38.8], [-78.4, 39.2]]],
              },
            },
          ],
        },
        {
          id: 'l-w2-prob',
          name: '12"+ Snow Probability',
          type: 'snow',
          mode: 'probabilistic',
          visible: false,
          activeCategoryId: 'cat-w2-p2',
          categories: [
            { id: 'cat-w2-p1', label: 'Slight Chance', color: '#7dd3fc', min: '20', max: '50' },
            { id: 'cat-w2-p2', label: 'Likely', color: '#0369a1', min: '50', max: '85' },
          ],
          polygons: [
            {
              id: 'poly-w2-p1',
              categoryId: 'cat-w2-p2',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-76.0, 42.1], [-71.8, 43.9], [-70.6, 42.9], [-74.8, 41.4], [-76.0, 42.1]]],
              },
            },
          ],
        },
      ],
    },
    {
      id: 'win-3',
      name: 'Lake-Effect Tail',
      kind: 'period',
      span: 'Sun 06Z – Mon 00Z',
      activeLayerId: 'l-w3-snow',
      layers: [
        {
          id: 'l-w3-snow',
          name: 'LES Plume Totals',
          type: 'snow',
          mode: 'categorical',
          visible: true,
          activeCategoryId: 'cat-w3-s2',
          categories: [
            { id: 'cat-w3-s1', label: 'Flurries / Burst', color: '#7dd3fc', min: '2', max: '5' },
            { id: 'cat-w3-s2', label: 'Persistent Plume', color: '#1d4ed8', min: '5', max: '12' },
          ],
          polygons: [
            {
              id: 'poly-w3-erie',
              categoryId: 'cat-w3-s2',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-79.6, 42.5], [-77.6, 43.0], [-77.4, 42.2], [-79.4, 41.9], [-79.6, 42.5]]],
              },
            },
            {
              id: 'poly-w3-ontario',
              categoryId: 'cat-w3-s2',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-76.8, 43.8], [-74.8, 44.1], [-74.8, 43.3], [-76.6, 43.2], [-76.8, 43.8]]],
              },
            },
            {
              id: 'poly-w3-michigan',
              categoryId: 'cat-w3-s1',
              geometry: {
                type: 'Polygon',
                coordinates: [[[-86.6, 43.0], [-85.4, 43.0], [-85.2, 41.8], [-86.4, 41.8], [-86.6, 43.0]]],
              },
            },
          ],
        },
      ],
    },
  ],
});
