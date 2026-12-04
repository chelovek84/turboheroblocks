'use strict';
/*
 * The worlds. Each is a real place, built from map data by tools/maps/build_map.js into
 * js/maps/<id>.js and turned into blocks by js/mapworld.js. To add a place, run the tool for a new
 * area and add an entry here: saving and the world chooser pick it up (the 🗺️ World button
 * only shows when there is more than one world). Each world has its own save.
 *
 *   id, name, icon, about   shown in the world chooser ("about" = one short line)
 *   credit       data credit, shown in the world chooser (OpenStreetMap requires it)
 *   sky          sky and fog colour by day (0..1 RGB; js/daynight.js changes it at night)
 *   fogNear/Far  view distance (default FOG_NEAR / FOG_FAR in config.js); a city has many walls,
 *                so a shorter view keeps the HD 6670 fast
 *   gravity      blocks/s²
 *   clouds       how many clouds float by
 *   dayNight     has day and night (js/daynight.js)
 *   map          the map data (size, ground, streets, buildings, trees, start point, parked cars)
 *   firstMap     [sizeX, sizeZ, originX, originZ] of the map in saves that don't say (js/save.js migrateSave)
 */

const WORLD_THEMES = [
  {
    id: 'nornork', name: 'Nor Nork 5, 7, 8 & 9', icon: '🏙️', about: 'Real streets of Nor Nork, Yerevan',
    credit: 'Map © OpenStreetMap contributors',
    sky: [0.56, 0.80, 0.98], fogNear: 34, fogFar: 92, gravity: 28, clouds: 14, dayNight: true,
    map: MAP_NORNORK, firstMap: [400, 256, 0, 0],
  },
];

/** The world being played. Set by loadCurrentWorld() / switchWorld() (js/save.js). */
let worldTheme = WORLD_THEMES[0];

function findWorldTheme(id) {
  return WORLD_THEMES.find(theme => theme.id === id) || WORLD_THEMES[0];
}
