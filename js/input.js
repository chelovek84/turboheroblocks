'use strict';
/*
 * Keyboard and mouse. Mouse look uses pointer lock; releasing the lock (Esc) pauses.
 * pressKey() / releaseKey() are shared with the on-screen touch buttons, which "press"
 * the same key codes.
 */

const MOUSE_LOOK_SPEED = 0.0024;  // radians per pixel
const MOUSE_ORBIT_SPEED = 0.004;  // chase-cam orbit while driving
const MAX_ORBIT = 2.5;
const MAX_PITCH = 1.55;

/** Action for a key going down (also used by touch buttons). Held state goes into `keys`. */
function pressKey(code) {
  if (game.paused) return;
  keys[code] = true;
  if (/^(Digit|Numpad)[1-9]$/.test(code)) {
    selectSlot(parseInt(code.slice(-1), 10) - 1);
    return;
  }
  switch (code) {
    case 'KeyE': interact(); break;
    case 'KeyF': heroBlast(); break;
    case 'KeyV': summonEV(); break;
    case 'KeyR': goHome(); break;
    case 'KeyH': setHeroMode(!player.hero); break;
    case 'KeyM': toggleMute(); break;
    case 'KeyG': pauseGame(); break;  // show the controls guide
    case 'Space': jumpPressed(); break;
  }
}

function releaseKey(code) {
  keys[code] = false;
}

/** e.code, or a code made from e.key when a TV remote leaves e.code empty (digits). */
function keyCodeOf(e) {
  if (e.code) return e.code;
  return /^[0-9]$/.test(e.key) ? 'Digit' + e.key : e.key || '';
}

function requestPointerLock() {
  try {
    const result = canvas.requestPointerLock && canvas.requestPointerLock();
    if (result && result.catch) result.catch(() => { $('err').textContent = tr('Click PLAY again to start!'); });
  } catch (e) {
    // ignore: pointerlockerror shows the message
  }
  if (!canvas.requestPointerLock) hideMenu();  // no pointer lock support: just play
}

function initInput() {
  document.addEventListener('pointerlockchange', () => {
    game.pointerLocked = document.pointerLockElement === canvas;
    if (game.pointerLocked) {
      hideMenu();
    } else if (!game.paused) {  // Esc or G: show the guide
      showMenu();
      saveGame();
    }
    releaseAllKeys();
  });
  document.addEventListener('pointerlockerror', () => { $('err').textContent = tr('Click PLAY again to start!'); });

  canvas.addEventListener('click', () => {
    if (!game.pointerLocked && game.paused) {
      initAudio();
      requestPointerLock();
    }
  });

  document.addEventListener('mousemove', e => {
    if (!game.pointerLocked) return;
    const mx = e.movementX || 0, my = e.movementY || 0;
    if (Math.abs(mx) > 300 || Math.abs(my) > 300) return;  // some browsers send a huge jump on lock
    if (player.driving) {
      camera.orbit = clamp(camera.orbit - mx * MOUSE_ORBIT_SPEED, -MAX_ORBIT, MAX_ORBIT);
    } else {
      player.yaw -= mx * MOUSE_LOOK_SPEED;
      player.pitch = clamp(player.pitch - my * MOUSE_LOOK_SPEED, -MAX_PITCH, MAX_PITCH);
    }
  });

  document.addEventListener('mousedown', e => {
    if (!game.pointerLocked || game.paused || player.driving) return;
    if (e.button === 0) breakBlock();
    else if (e.button === 2) placeBlock();
  });
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('wheel', e => {
    if (!game.pointerLocked || game.paused) return;
    e.preventDefault();
    selectSlot(game.selectedSlot + (e.deltaY > 0 ? 1 : -1));
  }, { passive: false });

  document.addEventListener('keydown', e => {
    if (handleMenuKey(e) || handleRemoteKeyDown(e)) {  // menu screens (js/menu.js), TV remote keys (js/remote.js)
      e.preventDefault();
      return;
    }
    const code = keyCodeOf(e);
    // Stop the page scrolling / the browser using keys the game needs.
    if (code === 'Space' || code === 'Tab' || code.startsWith('Arrow') || (game.pointerLocked && (e.ctrlKey || code === 'KeyC'))) {
      e.preventDefault();
    }
    if (game.paused) return;
    if (e.repeat) {  // auto-repeat: keep holding, but don't repeat the action
      keys[code] = true;
      return;
    }
    pressKey(code);
  });
  document.addEventListener('keyup', e => {
    handleRemoteKeyUp(e);
    keys[keyCodeOf(e)] = false;
  });
  window.addEventListener('blur', releaseAllKeys);
  window.addEventListener('beforeunload', e => {
    saveGame();
    if (!game.paused) {  // "leave page?" so a stray Ctrl+W doesn't end the game
      e.preventDefault();
      e.returnValue = '';
    }
  });
}
