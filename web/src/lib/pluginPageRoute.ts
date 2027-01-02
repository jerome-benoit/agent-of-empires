import { matchRoutes } from "react-router-dom";

const ROUTE = [{ path: "/plugins/:pluginId/:pageId" }];

/** The plugin page that `pathname` opens, whatever its spelling: with a slash at its end, or escapes that it does not
 *  need. */
export function pluginPageAt(pathname: string): { plugin_id: string; id: string } | null {
  const { pluginId = "", pageId = "" } = matchRoutes(ROUTE, pathname)?.[0]?.params ?? {};
  return pageId ? { plugin_id: pluginId, id: pageId } : null;
}

export function isPluginPageAt(page: { plugin_id: string; id: string }, pathname: string): boolean {
  const at = pluginPageAt(pathname);
  return at?.plugin_id === page.plugin_id && at.id === page.id;
}

/** Whether going from one address to the other only moves a plugin's page to another of its places, which leaves the
 *  session beside it as it is. */
export function onlyMovesPluginPage(from: string, to: string): boolean {
  const [before, after] = [from, to].map((address) => new URL(address, window.location.origin));
  const page = pluginPageAt(before!.pathname);
  return (
    !!page &&
    isPluginPageAt(page, after!.pathname) &&
    before!.origin === after!.origin &&
    before!.searchParams.get("session") === after!.searchParams.get("session")
  );
}
