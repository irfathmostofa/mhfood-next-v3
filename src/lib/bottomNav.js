// Pages where the mobile bottom bar is hidden (they have their own sticky action bar).
export function showsBottomNav(pathname) {
  return !/^\/(product\/|checkout)/.test(pathname || "");
}
