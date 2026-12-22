// Opened straight from disk (file://), browsers block both the map tiles and
// the app's modules: explain how to start it properly. A classic script, not a
// module, so that it still runs from disk; a separate file rather than inline,
// so the page's Content-Security-Policy needs no exception for inline code.
if (location.protocol === 'file:') {
  const note = document.createElement('div');
  note.className = 'file-warning';
  note.innerHTML = 'This page can\'t run when opened as a file.<br>'
    + 'Double-click <code>start-weather.bat</code> in the project folder instead.';
  document.getElementById('map').appendChild(note);
}
