// Light / dark theme: starts from the OS setting; the header button flips it
// for this visit only (not remembered).
import { app } from './state.js';
import { renderDetail } from './detail.js';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const themeButton = document.getElementById('theme-toggle');

const isDark = () => {
  const forced = document.documentElement.dataset.theme;
  return forced ? forced === 'dark' : darkQuery.matches;
};

function syncThemeButton() {
  const dark = isDark();
  themeButton.textContent = dark ? '☀️' : '🌙';
  themeButton.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  themeButton.setAttribute('aria-label', themeButton.title);
}

themeButton.addEventListener('click', () => {
  document.documentElement.dataset.theme = isDark() ? 'light' : 'dark';
  syncThemeButton();
  if (app.selectedDay != null) renderDetail(); // charts read colors when drawn
});
// Re-draw charts in the right colors when the OS switches light/dark.
darkQuery.addEventListener('change', () => {
  syncThemeButton();
  if (app.selectedDay != null) renderDetail();
});
syncThemeButton();
