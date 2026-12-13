/* Resolve data paths both at localhost / and GitHub Pages /repository/. */
'use strict';
const atlasURL = value => {
  const path = String(value);
  if (/^https?:\/\//i.test(path)) return path;
  return new URL(path.replace(/^\//, ''), new URL('.', document.baseURI)).href;
};
window.AtlasPaths = Object.freeze({url: atlasURL});
