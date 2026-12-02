// Windows/desktop wrapper: opens the interface in its own window and runs the game behind it.
const { app, BrowserWindow, Menu } = require('electron');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');   // sound may start with the game
const path = require('path'), fs = require('fs');
const { start } = require('./server.js');

let win = null, srv = null, gameGone = false, closing = false;
// one copy at a time: two would share one save. A second launch brings the open window forward instead
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(async () => {
  // packaged: <folder>/game/frogcomposband.exe beside the program; from source: the repository
  const packed = path.join(path.dirname(process.execPath), 'game');
  const root = fs.existsSync(packed) ? packed : path.resolve(__dirname, '..');
  const args = process.argv.slice(app.isPackaged ? 1 : 2).filter(a => /^-[a-zA-Z]/.test(a) && !a.startsWith('--'));
  // the game ending closes the program, unless the page keeps it open after a death to offer a new character
  let exitT = 0;
  srv = await start({ root, args, port: 47613, onExit: () => { gameGone = true; exitT = setTimeout(() => app.exit(0), closing ? 0 : 2500); },
    onKeep: () => { if (!closing) clearTimeout(exitT); }, onLeave: () => app.exit(0), onRespawn: () => { clearTimeout(exitT); gameGone = false; } });
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1600, height: 900, minWidth: 1280, minHeight: 720, backgroundColor: '#08090a', show: false, title: 'FrogComposband',
    icon: path.join(__dirname, 'ui', 'icon.png'), webPreferences: { backgroundThrottling: false, contextIsolation: true } });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return;
    if (k.key === 'F11' || (k.alt && k.key === 'Enter')) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  win.on('page-title-updated', e => e.preventDefault());
  // closing the window saves the game first
  win.on('close', e => { if (!gameGone && !closing) { e.preventDefault(); closing = true; srv.quit(); setTimeout(() => { srv.stop(); app.exit(0); }, 8000); } });
  // a game that has not finished by the time the program goes (stuck at a prompt, say) is stopped with it, never left running on its own
  process.on('exit', () => { try { srv && srv.stop(); } catch (e) {} });
  win.loadURL(`http://127.0.0.1:${srv.port}/`);
});
app.on('window-all-closed', () => app.quit());
