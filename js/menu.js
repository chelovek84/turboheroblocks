'use strict';
/*
 * Menus. Every start goes: choose how to play (#modeMenu: TV / PC / Touch) → the controls guide for
 * that mode (#menu) → PLAY. The guide is also the pause screen, so the keys are always one press away:
 * PC = G or Esc, TV remote = Back, Touch = ❓ or ⏸. "Change controls" goes back to the mode choice,
 * "World" opens the world chooser (#worldMenu, one card per WORLD_THEMES entry).
 *
 * The menus work with every input: mouse click, finger tap, or keys (arrows / Page ▲▼ move between
 * buttons, OK / Enter / Space press the selected one), so a TV remote can use them too.
 */

const MODE_TITLES = {
  pc: '🖥️ PC controls: keyboard + mouse',
  tv: '📺 TV remote controls',
  touch: '👆 Touch controls',
};

const MENU_SCREENS = ['modeMenu', 'menu', 'worldMenu'];

function isShown(id) {
  return $(id).style.display !== 'none';
}

/** Shows one menu screen and hides the others. */
function showScreen(id) {
  game.paused = true;
  for (const screen of MENU_SCREENS) $(screen).style.display = screen === id ? 'flex' : 'none';
}

/** 'tv', 'touch' or 'pc', from the current input flags. */
function currentMode() {
  return game.remoteMode ? 'tv' : game.touchMode ? 'touch' : 'pc';
}

/** A guess for the highlighted choice: a TV box has no mouse or touch screen, a phone has touch. */
function guessMode() {
  if (IS_ANDROID && !hasPointerDevice()) return 'tv';
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) return 'touch';
  return 'pc';
}

function showModeChooser() {
  showScreen('modeMenu');
  const mode = game.started ? currentMode() : guessMode();
  document.querySelector('#modeMenu [data-mode="' + mode + '"]').focus();
}

function chooseMode(mode) {
  if (mode === 'tv') armBackButton();  // so the remote's Back pauses instead of leaving (js/remote.js)
  setRemoteMode(mode === 'tv');
  setTouchMode(mode === 'touch');
  showMenu();
}

/** Shows the controls guide (start screen and pause screen). */
function showMenu() {
  showScreen('menu');
  updateMenuTexts();
  $('playBtn').focus();  // so OK / Enter presses it
}

/** The guide's texts that depend on the mode, the world, the progress or the language. */
function updateMenuTexts() {
  $('guideTitle').textContent = tr(MODE_TITLES[currentMode()]);
  $('worldBtn').textContent = tr('🗺️ World: {world}', { world: worldTheme.icon + ' ' + tr(worldTheme.name) });
  $('worldBtn').style.display = WORLD_THEMES.length > 1 ? '' : 'none';  // only one world: nothing to choose
  $('timeBtn').textContent = timeModeLabel();
  $('progress').innerHTML = progressSummary();
  $('playBtn').textContent = tr(game.started ? '▶ KEEP PLAYING' : '▶ PLAY');
}

function showWorldChooser() {
  showScreen('worldMenu');
  document.querySelectorAll('#worldBtns button').forEach(button => {
    const here = button.dataset.world === worldTheme.id;
    button.classList.toggle('here', here);
    if (here) button.focus();
  });
}

function chooseWorld(id) {
  switchWorld(id);
  showMenu();
}

/** One big button per world type. */
function buildWorldButtons() {
  const box = $('worldBtns');
  box.textContent = '';
  for (const theme of WORLD_THEMES) {
    const button = document.createElement('button');
    button.dataset.world = theme.id;
    button.innerHTML = '<span class="icon">' + theme.icon + '</span>' + tr(theme.name) + '<small>' + tr(theme.about) + '</small>' +
      (theme.credit ? '<small class="credit">' + tr(theme.credit) + '</small>' : '');
    button.addEventListener('click', () => chooseWorld(theme.id));
    box.appendChild(button);
  }
}

function hideMenu() {
  game.paused = false;
  game.started = true;
  $('menu').style.display = 'none';
}

function startTouchPlay() {
  hideMenu();
  releaseAllTouch();
  try {
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) {
      const request = root.requestFullscreen();
      if (request && request.then) {
        request
          .then(() => {
            if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
          })
          .catch(() => {});
      }
    }
  } catch (_) {
    // fullscreen is a nice-to-have
  }
}

/** PLAY / KEEP PLAYING: start the way the chosen mode plays. */
function playPressed() {
  initAudio();  // browsers only allow sound after a click/tap/key press
  $('err').textContent = '';
  switch (currentMode()) {
    case 'tv': startRemotePlay(); break;
    case 'touch': startTouchPlay(); break;
    default: requestPointerLock();  // unpauses in the pointerlockchange handler
  }
}

/** Pause and show the guide (⏸ / ❓, the remote's Back, G, or the tab being hidden). */
function pauseGame() {
  if (game.paused) return;
  if (game.pointerLocked) {
    document.exitPointerLock();  // pointerlockchange then shows the guide and saves
    return;
  }
  showMenu();
  saveGame();
  releaseAllTouch();
}

/** Buttons of the menu screen that is showing, or null when no menu is showing. */
function menuButtons() {
  const id = MENU_SCREENS.find(isShown);
  if (!id) return null;
  const screen = $(id);
  return Array.from(screen.querySelectorAll('button')).filter(b => !b.disabled && b.offsetParent !== null);
}

/** Keys on a menu screen. Returns true when handled. Called first by the keydown handler. */
function handleMenuKey(e) {
  const buttons = menuButtons();
  if (!buttons || !buttons.length) return false;
  const i = buttons.indexOf(document.activeElement);
  switch (e.key) {
    case 'ArrowUp': case 'ArrowLeft': case 'PageUp': case 'ChannelUp':
      buttons[i < 0 ? 0 : Math.max(0, i - 1)].focus();
      return true;
    case 'ArrowDown': case 'ArrowRight': case 'PageDown': case 'ChannelDown':
      buttons[i < 0 ? 0 : Math.min(buttons.length - 1, i + 1)].focus();
      return true;
    case 'Enter': case ' ':
      if (!e.repeat) (buttons[i] || buttons[0]).click();
      return true;
  }
  return false;
}

function initMenu() {
  document.querySelectorAll('#modeMenu [data-mode]').forEach(button => {
    button.addEventListener('click', () => chooseMode(button.dataset.mode));
  });
  $('playBtn').addEventListener('click', playPressed);
  $('newBtn').addEventListener('click', newWorld);
  $('modeBtn').addEventListener('click', showModeChooser);
  $('worldBtn').addEventListener('click', showWorldChooser);
  $('worldBackBtn').addEventListener('click', showMenu);
  $('timeBtn').addEventListener('click', () => { $('timeBtn').textContent = cycleTimeMode(); });
  buildWorldButtons();
  events.on('language', () => {
    buildWorldButtons();
    updateMenuTexts();
    resetHUDCache();
    $('err').textContent = '';
    $('toast').style.opacity = 0;  // (these two are in the old language)
    $('blockName').style.opacity = 0;
  });
  $('tbPause').addEventListener('click', pauseGame);
  $('tbHelp').addEventListener('click', pauseGame);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    saveGame();
    if (game.touchMode || game.remoteMode) pauseGame();
  });
}
