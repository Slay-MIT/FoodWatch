/**
 * Meal photos live in the app's Documents/photos folder, but iOS can move the app's
 * whole data folder (a new random id in its path) when the app is reinstalled or
 * updated, which happens with every Sideloadly install. A saved full path then points
 * at a folder that no longer exists. This rewrites such a path to the current folder.
 */
export function relocatePhotoUri(uri: string, documentUri: string): string {
  const m = uri.match(/\/Documents\/(photos\/[^/]+)$/);
  if (!m) return uri;
  const base = documentUri.endsWith('/') ? documentUri : `${documentUri}/`;
  return base + m[1];
}
