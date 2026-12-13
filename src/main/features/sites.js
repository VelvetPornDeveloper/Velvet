// Site list and favorite sites for the renderer pages.
const { ipcMain } = require('electron');
const bus = require('../bus');
const { sites, favorites, publicList } = require('../catalog');

function registerSites({ nav }) {
  const toggleFavorite = () => {
    favorites.toggle(nav.current.name);
    bus.emit('menu');
    bus.emit('state');
  };

  ipcMain.handle('sites', () => publicList());
  ipcMain.handle('favorites', () => favorites.indexes());
  ipcMain.on('toggle-favorite', toggleFavorite);
  ipcMain.on('remove-favorite', (_e, idx) => {
    if (!sites[idx]) return;
    favorites.remove(sites[idx].name);
    bus.emit('menu');
    bus.emit('state');
  });

  return { toggleFavorite };
}

module.exports = { registerSites };
