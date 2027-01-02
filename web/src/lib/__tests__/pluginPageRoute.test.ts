// @vitest-environment jsdom
import { createElement } from "react";
import { renderHook } from "@testing-library/react";
import { MemoryRouter, useMatch } from "react-router-dom";
import { expect, it } from "vitest";
import { isPluginPageAt, onlyMovesPluginPage } from "../pluginPageRoute";

it("names the page an address opens as the router does", () => {
  for (const [pathname, here] of [
    ["/plugins/acme.desks/desks", true],
    ["/plugins/acme.desks/desks/", true],
    ["/plugins/acme%2Edesks/d%65sks", true],
    ["/plugins/acme%2Edesks%2Fdesks", false],
    ["/plugins/acme.desks/%zz", false],
  ] as const) {
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: [pathname] }, children);
    const { result } = renderHook(() => useMatch("/plugins/:pluginId/:pageId")?.params, { wrapper });
    expect(result.current?.pluginId === "acme.desks" && result.current.pageId === "desks", pathname).toBe(here);
    expect(isPluginPageAt({ plugin_id: "acme.desks", id: "desks" }, pathname), pathname).toBe(here);
    const at = (link: string) => `${pathname}?link=${link}&session=s1`;
    expect(onlyMovesPluginPage(at("one"), "/plugins/acme.desks/desks?session=s1"), pathname).toBe(here);
  }
});
