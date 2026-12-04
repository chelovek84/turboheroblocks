'use strict';
/*
 * Every car type in one place. To add a car, add an entry to CAR_TYPES (and a mission reward
 * in js/missions.js if it should be unlocked). Nothing else needs to change.
 *
 *   name, icon   shown in toasts and the progress line
 *   color        signature paint colour (starter cars also get random colours when summoned)
 *   speed        multiplier for top speed and turbo speed (1 = normal)
 *   starter      always available (otherwise unlocked through js/progress.js)
 *   wheels       a key of CAR_WHEELS
 *   lift         raises the body above the wheels (monster truck)
 *   parts        boxes in the car's local frame: x = right, y = up, front toward −z.
 *                Colour is a CAR_PALETTE name, 'body' (the car's paint) or [r, g, b].
 *
 * All cars share one collision shape (CAR_TUNING.halfWidth / height / axleOffset), so a new
 * model only changes the looks and the speed, never the physics.
 */

const CAR_PALETTE = {
  dark: [0.12, 0.12, 0.15],
  glass: [0.1, 0.16, 0.26],
  white: [1, 1, 0.92],
  red: [1, 0.12, 0.12],
  gold: [1, 0.8, 0.15],
  hub: [0.82, 0.84, 0.9],
};

/** A solid, sun-shaded box. */
const solid = (color, x0, y0, z0, x1, y1, z1) => ({ color, glow: false, box: [x0, y0, z0, x1, y1, z1] });
/** An additive light box (headlight halo, neon). */
const light = (color, x0, y0, z0, x1, y1, z1) => ({ color, glow: true, box: [x0, y0, z0, x1, y1, z1] });
/** A light that blinks: phase 0 and phase 1 take turns (police lights). */
const flasher = (phase, color, x0, y0, z0, x1, y1, z1) => ({ color, glow: true, flash: phase, box: [x0, y0, z0, x1, y1, z1] });

/**
 * Wheel sets. Each wheel spans x = inner…outer (mirrored on the left), y = 0…height and
 * z = axleZ ± halfLength (front and back); the hub cap sits on the outside at y = hubY0…hubY1.
 */
const CAR_WHEELS = {
  normal: { inner: 0.7, outer: 1.0, height: 0.68, halfLength: 0.34, axleZ: 1.05, hubY0: 0.2, hubY1: 0.48, hubHalf: 0.14 },
  big: { inner: 0.72, outer: 1.18, height: 1.1, halfLength: 0.52, axleZ: 1.1, hubY0: 0.33, hubY1: 0.77, hubHalf: 0.21 },
};

const CAR_TYPES = [
  {
    name: 'Cyber-Silver Truck', icon: '🛻', color: [0.76, 0.79, 0.84], speed: 1, starter: true, wheels: 'normal', lift: 0,
    parts: [  // angular cab and an open bed at the back
      solid('body', -0.9, 0.3, -1.75, 0.9, 0.85, 1.75),       // chassis
      solid('body', -0.88, 0.85, -1.75, 0.88, 0.98, -0.6),    // bonnet
      solid('body', -0.86, 0.85, -0.6, 0.86, 1.5, 0.7),       // cab
      solid('glass', -0.87, 1.0, -0.5, 0.87, 1.4, 0.55),      // side windows
      solid('glass', -0.75, 1.0, -0.62, 0.75, 1.42, -0.58),   // windscreen
      solid('body', -0.9, 0.85, 0.7, -0.75, 1.1, 1.75),       // bed wall, left
      solid('body', 0.75, 0.85, 0.7, 0.9, 1.1, 1.75),         // bed wall, right
      solid('dark', -0.75, 0.85, 0.7, 0.75, 0.88, 1.72),      // bed floor
      solid([0.85, 1, 1], -0.88, 0.88, -1.79, 0.88, 0.95, -1.75),  // full-width light bar
      light([0.25, 0.5, 0.5], -0.9, 0.86, -1.82, 0.9, 0.97, -1.76),
      solid('red', -0.88, 0.88, 1.75, 0.88, 0.95, 1.79),      // tail light bar
    ],
  },
  {
    name: 'Neon-Blue Sports EV', icon: '🏎️', color: [0.1, 0.45, 1.0], speed: 1, starter: true, wheels: 'normal', lift: 0,
    parts: [  // low, glass canopy, rear wing, neon side stripe
      solid('body', -0.92, 0.28, -1.6, 0.92, 0.72, 1.65),     // body
      solid('body', -0.85, 0.28, -1.95, 0.85, 0.55, -1.6),    // nose
      solid('glass', -0.72, 0.72, -0.55, 0.72, 1.12, 0.85),   // canopy
      solid('body', -0.66, 1.12, -0.35, 0.66, 1.17, 0.7),     // roof
      solid('dark', -0.6, 0.72, 1.35, -0.5, 1.0, 1.45),       // wing post, left
      solid('dark', 0.5, 0.72, 1.35, 0.6, 1.0, 1.45),         // wing post, right
      solid('dark', -0.92, 1.0, 1.25, 0.92, 1.07, 1.6),       // rear wing
      solid([0.25, 1, 1], -0.94, 0.4, -1.5, 0.94, 0.46, 1.5), // neon stripe
      light([0.1, 0.35, 0.35], -0.96, 0.38, -1.52, 0.96, 0.48, 1.52),
      solid('white', -0.8, 0.42, -1.97, -0.4, 0.5, -1.93),    // headlights
      solid('white', 0.4, 0.42, -1.97, 0.8, 0.5, -1.93),
      light([0.3, 0.3, 0.25], -0.82, 0.4, -2.0, 0.82, 0.52, -1.92),
      solid('red', -0.85, 0.55, 1.65, 0.85, 0.62, 1.69),      // tail lights
    ],
  },
  {
    name: 'Red Hero Roadster', icon: '🚗', color: [0.92, 0.12, 0.12], speed: 1, starter: true, wheels: 'normal', lift: 0,
    parts: [  // open two-seater with a gold hero emblem and tail fin
      solid('body', -0.9, 0.3, -1.85, 0.9, 0.8, 1.6),         // body
      solid([0.6, 0.85, 1], -0.8, 0.8, -0.5, 0.8, 1.2, -0.42),  // windscreen
      solid('dark', -0.7, 0.8, 0.1, -0.12, 0.95, 0.6),        // seats
      solid('dark', 0.12, 0.8, 0.1, 0.7, 0.95, 0.6),
      solid('dark', -0.7, 0.8, 0.6, -0.12, 1.3, 0.75),        // seat backs
      solid('dark', 0.12, 0.8, 0.6, 0.7, 1.3, 0.75),
      solid('gold', -0.15, 0.8, -1.84, 0.15, 0.83, -0.5),     // bonnet stripe
      solid('gold', -0.28, 0.8, -1.55, 0.28, 0.88, -1.05),    // emblem
      solid('body', -0.14, 0.88, -1.42, 0.14, 0.9, -1.18),    // emblem centre
      solid('gold', -0.05, 0.8, 0.9, 0.05, 1.35, 1.59),       // tail fin
      solid('white', -0.8, 0.5, -1.88, -0.4, 0.62, -1.84),    // headlights
      solid('white', 0.4, 0.5, -1.88, 0.8, 0.62, -1.84),
      light([0.3, 0.3, 0.25], -0.82, 0.48, -1.91, 0.82, 0.64, -1.83),
      solid('red', -0.85, 0.6, 1.6, 0.85, 0.68, 1.64),        // tail lights
    ],
  },
  {
    name: 'Police Patrol EV', icon: '🚓', color: [0.95, 0.95, 0.97], speed: 1.05, wheels: 'normal', lift: 0,
    parts: [  // white saloon, black doors, flashing red/blue light bar
      solid('body', -0.92, 0.3, -1.85, 0.92, 0.85, 1.75),     // body
      solid('dark', -0.94, 0.4, -0.7, 0.94, 0.75, 0.7),       // black doors
      solid('body', -0.82, 0.85, -0.7, 0.82, 1.35, 0.9),      // cabin
      solid('glass', -0.84, 0.95, -0.6, 0.84, 1.28, 0.8),     // side windows
      solid('glass', -0.7, 0.92, -0.74, 0.7, 1.3, -0.7),      // windscreen
      solid('dark', -0.62, 1.35, -0.1, 0.62, 1.42, 0.25),     // light bar base
      solid([0.5, 0.05, 0.05], -0.6, 1.42, -0.08, -0.04, 1.56, 0.23),  // red lamp
      solid([0.05, 0.12, 0.5], 0.04, 1.42, -0.08, 0.6, 1.56, 0.23),    // blue lamp
      flasher(0, [1, 0.15, 0.1], -0.66, 1.38, -0.14, -0.02, 1.62, 0.29),
      flasher(1, [0.15, 0.35, 1], 0.02, 1.38, -0.14, 0.66, 1.62, 0.29),
      solid('white', -0.8, 0.5, -1.89, -0.4, 0.6, -1.85),     // headlights
      solid('white', 0.4, 0.5, -1.89, 0.8, 0.6, -1.85),
      light([0.3, 0.3, 0.25], -0.82, 0.48, -1.92, 0.82, 0.62, -1.84),
      solid('red', -0.85, 0.6, 1.75, 0.85, 0.68, 1.79),       // tail lights
    ],
  },
  {
    name: 'Mega Monster Truck', icon: '🚙', color: [0.2, 0.85, 0.3], speed: 0.95, wheels: 'big', lift: 0.45,
    parts: [  // tall body on giant wheels, roof spotlights
      solid('body', -0.85, 0.35, -1.6, 0.85, 0.85, 1.6),      // chassis
      solid('body', -0.8, 0.85, -0.5, 0.8, 1.45, 0.6),        // cab
      solid('glass', -0.82, 0.95, -0.4, 0.82, 1.38, 0.5),     // side windows
      solid('glass', -0.7, 0.95, -0.53, 0.7, 1.4, -0.49),     // windscreen
      solid('dark', -0.85, 0.85, 0.6, 0.85, 1.0, 1.6),        // bed
      solid('dark', -0.8, 1.45, 0.45, 0.8, 1.55, 0.6),        // roll bar
      solid('white', -0.6, 1.45, -0.45, 0.6, 1.55, -0.35),    // roof spotlights
      light([0.35, 0.35, 0.3], -0.62, 1.43, -0.5, 0.62, 1.57, -0.3),
      solid('gold', -0.86, 0.5, -1.2, 0.86, 0.6, 1.2),        // flame stripe
      solid('red', -0.8, 0.6, 1.6, 0.8, 0.7, 1.64),           // tail lights
    ],
  },
  {
    name: 'Rocket Racer', icon: '🚀', color: [1, 0.45, 0.1], speed: 1.15, wheels: 'normal', lift: 0,
    parts: [  // long pointed nose, fins and two glowing thrusters
      solid('body', -0.85, 0.25, -1.7, 0.85, 0.65, 1.7),      // body
      solid('body', -0.55, 0.25, -2.25, 0.55, 0.5, -1.7),     // nose
      solid('glass', -0.45, 0.65, -0.6, 0.45, 0.98, 0.4),     // cockpit
      solid('dark', -1.02, 0.4, 0.9, -0.85, 1.0, 1.65),       // side fins
      solid('dark', 0.85, 0.4, 0.9, 1.02, 1.0, 1.65),
      solid('body', -0.06, 0.65, 0.8, 0.06, 1.4, 1.7),        // tail fin
      solid('dark', -0.6, 0.3, 1.7, -0.15, 0.6, 1.95),        // thrusters
      solid('dark', 0.15, 0.3, 1.7, 0.6, 0.6, 1.95),
      light([0.7, 0.35, 0.1], -0.55, 0.33, 1.95, -0.2, 0.57, 2.15),
      light([0.7, 0.35, 0.1], 0.2, 0.33, 1.95, 0.55, 0.57, 2.15),
      solid('white', -0.45, 0.33, -2.27, -0.15, 0.42, -2.23), // headlights
      solid('white', 0.15, 0.33, -2.27, 0.45, 0.42, -2.23),
    ],
  },
  {
    name: 'Golden Hero Supercar', icon: '🏆', color: [1, 0.78, 0.15], speed: 1.2, wheels: 'normal', lift: 0,
    parts: [  // wide and low, dark canopy, red hero stripes, cape-red spoiler, golden underglow
      solid('body', -0.95, 0.25, -1.9, 0.95, 0.68, 1.7),      // body
      solid('glass', -0.65, 0.68, -0.6, 0.65, 1.05, 0.7),     // canopy
      solid('red', -0.2, 0.68, -1.88, 0.2, 0.71, -0.6),       // bonnet stripe
      solid('red', -0.2, 1.05, -0.55, 0.2, 1.08, 0.65),       // roof stripe
      solid('white', -0.15, 0.71, -1.5, 0.15, 0.76, -1.2),    // star emblem
      solid('dark', -0.7, 0.68, 1.4, -0.6, 0.95, 1.5),        // spoiler posts
      solid('dark', 0.6, 0.68, 1.4, 0.7, 0.95, 1.5),
      solid('red', -0.95, 0.95, 1.3, 0.95, 1.02, 1.7),        // spoiler
      light([0.45, 0.32, 0.05], -0.97, 0.2, -1.8, 0.97, 0.3, 1.6),  // underglow
      solid('white', -0.85, 0.42, -1.92, -0.45, 0.5, -1.88),  // headlights
      solid('white', 0.45, 0.42, -1.92, 0.85, 0.5, -1.88),
      light([0.3, 0.3, 0.25], -0.87, 0.4, -1.95, 0.87, 0.52, -1.87),
      solid('red', -0.9, 0.5, 1.7, 0.9, 0.58, 1.74),          // tail lights
    ],
  },  {
    name: 'Pet Rescue Van', icon: '🚑', color: [0.96, 0.96, 0.96], speed: 1, wheels: 'normal', lift: 0,
    parts: [  // tall white van, green stripe and paw badges, green/white roof lights
      solid('body', -0.92, 0.3, -1.8, 0.92, 1.55, 1.75),      // body
      solid('glass', -0.8, 0.95, -1.83, 0.8, 1.42, -1.79),    // windscreen
      solid('glass', -0.94, 1.0, -1.5, 0.94, 1.42, -0.7),     // side windows
      solid([0.2, 0.75, 0.3], -0.94, 0.6, -1.7, 0.94, 0.76, 1.7),  // green stripe
      solid([0.2, 0.75, 0.3], -0.95, 0.95, 0.15, -0.93, 1.3, 0.55), // paw badges
      solid([0.2, 0.75, 0.3], 0.93, 0.95, 0.15, 0.95, 1.3, 0.55),
      solid([0.2, 0.75, 0.3], -0.95, 1.33, 0.12, -0.93, 1.4, 0.22),
      solid([0.2, 0.75, 0.3], -0.95, 1.33, 0.48, -0.93, 1.4, 0.58),
      solid([0.2, 0.75, 0.3], 0.93, 1.33, 0.12, 0.95, 1.4, 0.22),
      solid([0.2, 0.75, 0.3], 0.93, 1.33, 0.48, 0.95, 1.4, 0.58),
      solid('dark', -0.5, 1.55, -1.3, 0.5, 1.6, -1.0),        // light bar base
      flasher(0, [0.2, 1, 0.4], -0.52, 1.58, -1.32, -0.02, 1.74, -0.98),
      flasher(1, [0.9, 0.9, 0.9], 0.02, 1.58, -1.32, 0.52, 1.74, -0.98),
      solid('white', -0.8, 0.5, -1.84, -0.4, 0.6, -1.8),      // headlights
      solid('white', 0.4, 0.5, -1.84, 0.8, 0.6, -1.8),
      light([0.3, 0.3, 0.25], -0.82, 0.48, -1.87, 0.82, 0.62, -1.79),
      solid('red', -0.85, 0.5, 1.75, 0.85, 0.62, 1.79),       // tail lights
    ],
  },  {
    name: 'Yerevan Taxi', icon: '🚕', color: [1, 0.8, 0.08], speed: 1.12, wheels: 'normal', lift: 0,
    parts: [  // yellow saloon with a checkered roof sign and a green "free" light
      solid('body', -0.92, 0.3, -1.85, 0.92, 0.82, 1.75),     // body
      solid('body', -0.82, 0.82, -0.7, 0.82, 1.32, 0.9),      // cabin
      solid('glass', -0.84, 0.92, -0.6, 0.84, 1.25, 0.8),     // side windows
      solid('glass', -0.7, 0.9, -0.74, 0.7, 1.28, -0.7),      // windscreen
      solid('dark', -0.94, 0.5, -1.6, 0.94, 0.58, 1.6),       // black side stripe
      solid('white', -0.4, 1.32, -0.1, 0.4, 1.52, 0.2),       // roof sign
      solid('dark', -0.4, 1.32, -0.12, -0.2, 1.42, 0.22),     // checkers
      solid('dark', 0, 1.32, -0.12, 0.2, 1.42, 0.22),
      solid('dark', -0.2, 1.42, -0.12, 0, 1.52, 0.22),
      solid('dark', 0.2, 1.42, -0.12, 0.4, 1.52, 0.22),
      light([0.1, 0.6, 0.2], 0.5, 1.32, -0.05, 0.62, 1.44, 0.07),  // green light: free!
      solid('white', -0.8, 0.5, -1.89, -0.4, 0.6, -1.85),     // headlights
      solid('white', 0.4, 0.5, -1.89, 0.8, 0.6, -1.85),
      light([0.3, 0.3, 0.25], -0.82, 0.48, -1.92, 0.82, 0.62, -1.84),
      solid('red', -0.85, 0.6, 1.75, 0.85, 0.68, 1.79),       // tail lights
    ],
  },
  {
    name: 'Fire Rescue Truck', icon: '🚒', color: [0.88, 0.1, 0.08], speed: 1.1, wheels: 'normal', lift: 0,
    parts: [  // red cab, silver shutters, ladder on the roof, flashing orange/blue lights
      solid('body', -0.92, 0.3, -1.95, 0.92, 0.9, 1.85),      // chassis
      solid('body', -0.9, 0.9, -1.95, 0.9, 1.5, -0.7),        // cab
      solid('glass', -0.78, 0.98, -1.98, 0.78, 1.42, -1.94),  // windscreen
      solid('glass', -0.92, 1.0, -1.75, 0.92, 1.4, -0.95),    // side windows
      solid('body', -0.9, 0.9, -0.62, 0.9, 1.4, 1.85),        // equipment body
      solid('hub', -0.93, 0.72, -0.45, 0.93, 1.25, 0.55),     // silver shutters
      solid('hub', -0.93, 0.72, 0.7, 0.93, 1.25, 1.7),
      solid('white', -0.94, 0.5, -1.9, 0.94, 0.6, 1.8),       // white stripe
      solid('hub', -0.42, 1.5, -1.1, -0.32, 1.6, 1.95),       // ladder rails
      solid('hub', 0.32, 1.5, -1.1, 0.42, 1.6, 1.95),
      ...[-0.8, -0.3, 0.2, 0.7, 1.2, 1.7].map(z => solid('hub', -0.34, 1.52, z - 0.05, 0.34, 1.58, z + 0.05)),  // rungs
      solid('dark', -0.45, 1.4, 1.3, 0.45, 1.5, 1.5),         // ladder rest
      solid('dark', -0.8, 1.5, -1.6, 0.8, 1.55, -1.3),        // light bar base
      flasher(0, [1, 0.45, 0.05], -0.8, 1.54, -1.62, -0.1, 1.72, -1.28),
      flasher(1, [0.15, 0.35, 1], 0.1, 1.54, -1.62, 0.8, 1.72, -1.28),
      solid('white', -0.8, 0.62, -1.99, -0.45, 0.76, -1.95),  // headlights
      solid('white', 0.45, 0.62, -1.99, 0.8, 0.76, -1.95),
      light([0.3, 0.3, 0.25], -0.82, 0.6, -2.02, 0.82, 0.78, -1.94),
      solid('gold', -0.85, 0.62, 1.85, 0.85, 0.7, 1.89),      // tail lights
    ],
  },
  {
    name: 'Yerevan Trolleybus', icon: '🚎', color: [0.12, 0.55, 0.3], speed: 0.9, wheels: 'normal', lift: 0,
    parts: [
      solid('body', -0.92, 0.3, -1.9, 0.92, 1.9, 1.9),
      solid('glass', -0.82, 1.35, -1.92, 0.82, 1.78, -1.88),
      solid('glass', -0.94, 1.0, -1.5, 0.94, 1.6, 1.55),
      solid('white', -0.95, 0.55, -1.7, 0.95, 0.68, 1.65),
      solid('dark', -0.12, 1.9, -0.1, -0.06, 2.7, 1.7),
      solid('dark', 0.06, 1.9, -0.1, 0.12, 2.7, 1.7),
      solid('white', -0.8, 0.6, -1.95, -0.45, 0.72, -1.91),
      solid('white', 0.45, 0.6, -1.95, 0.8, 0.72, -1.91),
      solid('red', -0.85, 0.6, 1.85, 0.85, 0.72, 1.89),
    ],
  },
];

/** A valid car type index (old saves, bad data → the truck). */
function validCarType(type) {
  return Number.isInteger(type) && type >= 0 && type < CAR_TYPES.length ? type : 0;
}
