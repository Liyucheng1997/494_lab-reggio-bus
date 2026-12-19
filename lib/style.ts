import type {
  StyleSpecification,
  LayerSpecification,
  FilterSpecification,
} from "maplibre-gl";
const match = (...classes: string[]): FilterSpecification => [
  "in",
  "class",
  ...classes,
];
const rounded = { "line-cap": "round", "line-join": "round" } as const;
function street(
  id: string,
  classes: string[],
  width: number,
  casing: boolean,
): LayerSpecification {
  return {
    id: id + (casing ? "-outline" : ""),
    source: "tiles",
    "source-layer": "transportation",
    filter: match(...classes),
    type: "line",
    layout: rounded,
    paint: {
      "line-color": casing
        ? "#e0d8c6"
        : id === "motorway"
          ? "#ffedc5"
          : "#fffef9",
      "line-width": [
        "interpolate",
        ["exponential", 1.8],
        ["zoom"],
        9,
        0.3,
        13,
        width + (casing ? 1.6 : 0),
        16,
        5 * width + (casing ? 2 : 0),
        19,
        30 * width,
      ],
    },
  };
}
const roads: [string, string[], number][] = [
  ["alley", ["service", "track", "path", "pedestrian"], 1.15],
  ["street", ["minor", "unclassified", "residential", "living_street"], 2.4],
  ["avenue", ["tertiary", "secondary", "primary"], 5],
  ["motorway", ["motorway", "trunk"], 6],
];
const text = {
  "text-field": ["get", "name"],
  "text-font": ["Noto Sans Regular"],
  "text-size": 12,
} as const;
const ink = {
  "text-color": "#716e5f",
  "text-halo-color": "#fffef9",
  "text-halo-width": 1.5,
};
export function baseStyle(): StyleSpecification {
  const layers = [
    {
      id: "base",
      type: "background",
      paint: { "background-color": "#f8f2e4" },
    },
    ...(
      [
        [
          "landuse",
          "#f5efdf",
          ["residential", "commercial", "retail", "industrial"],
        ],
        ["landuse", "#f8e6d9", ["hospital"]],
        ["landuse", "#f7eacd", ["school", "university"]],
        ["landcover", "#d7e3bb", ["grass", "wood", "forest", "meadow"]],
        [
          "landuse",
          "#c6d9ae",
          [
            "park",
            "grass",
            "pitch",
            "recreation_ground",
            "cemetery",
            "garden",
            "village_green",
          ],
        ],
      ] as [string, string, string[]][]
    ).map(([src, color, types], i) => ({
      id: "land" + i,
      source: "tiles",
      "source-layer": src,
      type: "fill",
      filter: match(...types),
      paint: { "fill-color": color },
    })),
    {
      id: "parks",
      source: "tiles",
      "source-layer": "park",
      type: "fill",
      paint: { "fill-color": "#bed5a5", "fill-opacity": 0.85 },
    },
    {
      id: "water",
      source: "tiles",
      "source-layer": "water",
      type: "fill",
      paint: { "fill-color": "#abd3cc" },
    },
    {
      id: "river",
      source: "tiles",
      "source-layer": "waterway",
      type: "line",
      paint: {
        "line-color": "#abd3cc",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 6],
      },
    },
    {
      id: "building",
      source: "tiles",
      "source-layer": "building",
      type: "fill",
      minzoom: 13,
      paint: {
        "fill-color": "#e8dbc1",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 15, 0.85],
      },
    },
    ...[true, false].flatMap((casing) =>
      roads.map(([id, classes, w]) => street(id, classes, w, casing)),
    ),
    {
      id: "rail",
      source: "tiles",
      "source-layer": "transportation",
      type: "line",
      filter: match("rail"),
      paint: { "line-color": "#cfc9bd", "line-width": 2.5 },
    },
    {
      id: "track",
      source: "tiles",
      "source-layer": "transportation",
      type: "line",
      filter: match("rail"),
      paint: {
        "line-color": "white",
        "line-width": 1.2,
        "line-dasharray": [4, 4],
      },
    },
    ...["outline", "routes"].map((id, i) => ({
      id,
      source: "lines",
      type: "line",
      layout: rounded,
      paint: {
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          i ? 2 : 3.5,
          14,
          i ? 5 : 8,
          17,
          i ? 6 : 9,
        ],
        "line-color": i ? ["get", "color"] : "#fff",
        "line-opacity": i ? 0.94 : 0.97,
      },
    })),
    {
      id: "road-names",
      source: "tiles",
      "source-layer": "transportation_name",
      type: "symbol",
      filter: match("primary", "secondary", "tertiary", "trunk", "motorway"),
      minzoom: 11,
      layout: {
        ...text,
        "symbol-placement": "line",
        "symbol-spacing": 340,
        "text-size": 12,
      },
      paint: ink,
    },
    {
      id: "lanes",
      source: "tiles",
      "source-layer": "transportation_name",
      type: "symbol",
      filter: match("minor", "residential", "pedestrian", "service"),
      minzoom: 14.2,
      layout: { ...text, "symbol-placement": "line", "text-size": 11 },
      paint: ink,
    },
    {
      id: "green-names",
      source: "tiles",
      "source-layer": "park",
      type: "symbol",
      minzoom: 12,
      layout: { ...text, "text-size": 11, "text-max-width": 10 },
      paint: { ...ink, "text-color": "#537751" },
    },
    {
      id: "district",
      source: "tiles",
      "source-layer": "place",
      type: "symbol",
      minzoom: 10,
      filter: match("neighbourhood", "suburb", "quarter", "village", "town"),
      layout: {
        ...text,
        "text-transform": "uppercase",
        "text-letter-spacing": 0.09,
        "text-size": 12,
      },
      paint: { ...ink, "text-color": "#707866" },
    },
    {
      id: "city",
      source: "tiles",
      "source-layer": "place",
      type: "symbol",
      filter: match("city"),
      maxzoom: 12.85,
      layout: {
        ...text,
        "text-font": ["Noto Sans Bold"],
        "text-size": 21,
        "text-max-width": 16,
        "text-allow-overlap": false,
      },
      paint: { ...ink, "text-color": "#3b5449", "text-halo-width": 2.5 },
    },
    {
      id: "trip-arrows",
      type: "symbol",
      source: "lines",
      filter: ["==", "directed", true],
      minzoom: 11,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 130,
        "text-field": "›",
        "text-font": ["Noto Sans Bold"],
        "text-keep-upright": false,
        "text-size": 17,
        "text-offset": [0, -0.06],
      },
      paint: {
        "text-color": "#fffdf6",
        "text-halo-color": "#115445",
        "text-halo-width": 0.65,
      },
    },
    {
      id: "stop-labels",
      type: "symbol",
      source: "stations",
      minzoom: 12,
      filter: ["==", "onRoute", true],
      layout: {
        ...text,
        "text-size": 11,
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 0.85,
        "text-max-width": 13,
        "text-padding": 6,
      },
      paint: { ...ink, "text-color": "#214e3f", "text-halo-width": 2 },
    },
    {
      id: "stops",
      type: "circle",
      source: "stations",
      paint: {
        "circle-color": "#fffef9",
        "circle-stroke-color": ["get", "color"],
        "circle-stroke-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          1,
          15,
          2,
        ],
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          1.3,
          13,
          2.7,
          16,
          5,
        ],
      },
    },
  ] as LayerSpecification[];
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      tiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
      lines: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      stations: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers,
  };
}
