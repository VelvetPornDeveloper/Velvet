// App-wide event bus so main-process modules can react to each other without direct imports.
//
// Events:
//   'state'          the toolbar state should be re-sent (current site, panel, playlist...)
//   'menu'           the application menu should be rebuilt
//   'sites-changed'  enabled sites / groups changed
//   'site-hidden'    a panel (search, library) now covers the site view
//   'panel-shown'    (name) the panel now on screen, or null for the site view
//   'main-closed'    the main window was closed: the app quits
//   'language'       the UI language changed
//   'library'        library or history data changed
//   'site-opening'   ({ keepPlaylist }) a site/page is about to be opened
//   'search-concurrency' (n) sites searched at the same time changed: the running search follows
const { EventEmitter } = require('events');

module.exports = new EventEmitter();
