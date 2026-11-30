'use strict';
/* Boot: set up the renderer, UI and input, load the saved world and run the frame loop. */

(function main() {
  initI18n();  // first: everything after it may show text
  if (!initRenderer($('c'))) {
    $('err').textContent = tr('Oh no! This computer\'s browser can\'t run WebGL. Try updating the graphics driver or browser.');
    $('playBtn').disabled = true;
    $('menu').style.display = 'flex';
    return;
  }

  initHUD();
  initInput();
  initTouch();
  initMenu();
  setTouchMode(game.touchMode);
  initRemote();
  initMapWorld();
  initLaps();
  initMissions();
  initCreatures();
  initPets();  // after initCreatures: its worldStarted listener adds the pet after the wild animals
  initDayNight();
  loadCurrentWorld();
  startWorld(loadSave());
  showModeChooser();  // every start: TV / PC / Touch → controls guide → PLAY

  let lastTime = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!(dt > 0)) dt = 0.016;
    dt = Math.min(dt, 0.05);  // after a hiccup, slow down rather than jump through walls

    if (!game.paused) update(dt);
    updateHUD();
    render();
  }
  requestAnimationFrame(frame);
})();
