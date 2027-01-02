// The rows a plugin page lists under its own row in the sidebar (`aoe.rows`).

import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/mockedTest";
import { mockStaticApis, mockSessionShellApis } from "./helpers/apiMocks";
import { openReviewPane } from "./helpers/panes";
import { mockSessionsList } from "./helpers/sessions";

const DESKS = {
  plugin_id: "acme.desks",
  id: "desks",
  title: "Desks",
  icon: "layers",
  url: "/api/plugins/acme.desks/pages/desks",
  capabilities: [],
  placement: "sidebar",
  split_view: true,
  deep_link: true,
};

const ROWS = [
  { link: "build", title: "Build", icon: "hammer", count: 4, label: "4 need you" },
  { link: "review", title: "Review", icon: "git-pull-request", count: 2, label: "2 need you" },
  { link: "bugs", title: "Bug reports", icon: "bug", count: 1, label: "1 needs you" },
  { link: "docs", title: "Docs", icon: "book-open" },
  { link: "release", title: "Releases", icon: "package", label: "Paused" },
];

// Shows the desk its link names, and selects its header tab; its start selects none. The buttons move on by themselves.
const FIXTURE = `<!doctype html><p id="at"></p><button onclick="show('review')">Next desk</button><button onclick="show(null)">All desks</button><script>
const { port1, port2 } = new MessageChannel();
const show = (link) => {
  const id = link ?? "all";
  document.getElementById("at").textContent = id;
  port1.postMessage({ aoeBridge: 1, id: 2, method: "header.tabs", params: { selected: link, tabs: [{ id, title: "At " + id }] } });
};
port1.onmessage = ({ data }) => (data.event === "context" || data.event === "link") && show(data.data.link);
parent.postMessage({ aoeBridge: 1, id: 1, method: "ready", params: { nonce: location.hash.slice(1) } }, "*", [port2]);
</script>`;

async function open(page: Page, path: string, about: Record<string, unknown> = {}, rows: unknown[] = ROWS, pages = 1) {
  await mockStaticApis(page, { about: { profile: "default", ...about } });
  await mockSessionShellApis(page);
  await mockSessionsList(page, () =>
    Array.from({ length: 30 }, (_, i) => ({ id: `sess-${i}`, title: `Session ${i}`, project_path: "/tmp/kit" })),
  );
  const entry = { plugin_id: DESKS.plugin_id, id: DESKS.id, slot: "page" };
  await page.route("**/api/plugins/ui-state", (r) =>
    r.fulfill({
      json: {
        entries: [{ ...entry, payload: { aoe: { count: 7, label: "7 need you", rows } } }],
        notifications: [],
        pages: [DESKS, ...Array.from({ length: pages - 1 }, (_, i) => ({ ...DESKS, id: `p${i}`, title: `Page ${i}` }))],
      },
    }),
  );
  await page.route(`**${DESKS.url}/ticket`, (r) => r.fulfill({ status: 204 }));
  await page.route(`**${DESKS.url}`, (r) => r.fulfill({ contentType: "text/html", body: FIXTURE }));
  await page.goto(path);
  const nav = page.getByRole("navigation", { name: "Plugin pages" });
  const frame = page.frameLocator("[data-testid=plugin-page-frame]");
  return {
    nav,
    row: (name: string) => nav.getByRole("button", { name, exact: true }),
    marked: nav.locator("[aria-current=page]"),
    at: frame.locator("#at"),
    next: frame.getByRole("button", { name: "Next desk" }),
    start: frame.getByRole("button", { name: "All desks" }),
  };
}

test("the marked row follows the page, a row keeps the session beside it, and the page's own row goes to its start", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { row, marked, at, next, start } = await open(page, "/plugins/acme.desks/desks?session=sess-1");
  await expect(at).toHaveText("all");
  await expect(marked).toHaveText("Desks");
  const pane = page.getByTestId("plugin-page-split-session");
  await pane.getByRole("button", { name: "Maximize session" }).click();
  await expect(at).toBeHidden();

  await row("Build, 4 need you").focus();
  await page.keyboard.press("Enter");
  await expect(at).toBeVisible();
  await expect(at).toHaveText("build");
  await expect(marked).toHaveText("Build4");
  await expect(page).toHaveURL("/plugins/acme.desks/desks?link=build&session=sess-1");
  await expect(pane).toBeVisible();

  await next.click();
  await expect(marked).toHaveText("Review2");
  // The address still says "build", and the page has moved on, also when it says it is in no row.
  await row("Build, 4 need you").click();
  await expect(marked).toHaveText("Build4");
  await start.click();
  await expect(marked).toHaveText("Desks");
  await expect(page).toHaveURL("/plugins/acme.desks/desks?link=build&session=sess-1");
  await row("Desks").click();
  await expect(page).toHaveURL("/plugins/acme.desks/desks?session=sess-1");
  await expect(pane).toBeVisible();
  await next.click();
  await expect(at).toHaveText("review");
  await row("Desks").click();
  await expect(at).toHaveText("all");
  await expect(marked).toHaveText("Desks");

  // Hiding the sidebar hands the focus of a row to the page's header button.
  await row("Docs").focus();
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.getByRole("banner").getByRole("button", { name: "Desks, 7 need you" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+b");

  // Folded, the page's row stands for the marked one under it, also after a reload.
  await next.click();
  await row("Desks rows").press("Enter");
  await expect(marked).toHaveText("Desks7");
  await expect(row("Desks rows")).toBeFocused();
  await page.reload();
  await expect(row("Desks rows")).toHaveAttribute("aria-expanded", "false");
  await expect(row("Docs")).toHaveCount(0);
});

test("another place of the page leaves a file edit beside it alone, and a refused way leaves the page where it is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/api/app-state/web-ui-state", (route) =>
    route.fulfill({ json: { "aoe-web-settings": JSON.stringify({ fileEditing: true }) } }),
  );
  await page.route("**/api/sessions/*/acp/files", (route) => route.fulfill({ json: { files: ["notes.txt"] } }));
  await page.route("**/api/sessions/*/file?*", (route) =>
    route.fulfill({ json: { content: "", version: "v1", is_binary: false, truncated: false } }),
  );
  const { row, marked, at, next } = await open(page, "/plugins/acme%2Edesks/desks/?link=build&session=sess-1");
  await expect(marked).toHaveText("Build4");
  await openReviewPane(page, "files");
  await page.getByRole("button", { name: "notes.txt", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Edit notes.txt" });
  await editor.fill("not saved");
  let reloads = 0;
  page.on("request", (request) => request.url().endsWith(DESKS.url) && reloads++);
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });

  const maximize = page.getByRole("button", { name: "Maximize session" });
  await maximize.click();
  await row("Docs").click();
  await expect(at).toHaveText("docs");
  await expect(at).toBeVisible();
  await expect(page).toHaveURL("/plugins/acme.desks/desks?link=docs&session=sess-1");
  await page.goBack();
  await expect(at).toHaveText("build");
  await expect(editor).toHaveValue("not saved");
  await maximize.click();
  await row("Build, 4 need you").click();
  await expect(at).toBeVisible();
  // A tapped notification of the phone app.
  await page.evaluate(() => {
    const detail = `${location.origin}/plugins/acme.desks/desks?link=bugs&session=sess-1`;
    window.dispatchEvent(new CustomEvent("aoe-app-open", { cancelable: true, detail }));
  });
  await expect(at).toHaveText("bugs");
  await row("Desks").click();
  await expect(at).toHaveText("all");
  expect(asked).toEqual([]);
  expect(reloads).toBe(0);

  // The palette's way has no session, so it asks. Refused, it changes nothing, also where the page moved on by itself.
  await next.click();
  await expect(marked).toHaveText("Review2");
  await maximize.click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("dialog").getByText("Desks", { exact: true }).click();
  await expect.poll(() => asked).toEqual(["Discard unsaved file changes?"]);
  await expect(at).toHaveText("review");
  await expect(marked).toHaveText("Review2");
  await expect(page.getByRole("button", { name: "Restore split" })).toBeVisible();
  await expect(editor).toHaveValue("not saved");
});

test("pages get more room only for rows, and a low window keeps the last row and a Session in reach", async ({
  page,
}) => {
  for (const [rows, limits] of [
    [[], { 390: 205, 667: 65, 1280: 240 }],
    [ROWS, { 390: 270, 667: 65, 1280: 280 }],
  ] as const) {
    await page.setViewportSize({ width: 390, height: 844 });
    const { nav, row } = await open(page, "/session/sess-0", {}, [...rows], 12);
    await page.getByTestId("topbar-menu").click();
    const height = async () => Math.round((await nav.boundingBox())!.height);
    await expect.poll(height).toBe(limits[390]);
    await page.setViewportSize({ width: 667, height: 375 });
    await expect.poll(height).toBe(limits[667]);
    for (const target of [row("Page 10"), page.getByRole("link", { name: /Session 29/ })]) {
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeInViewport({ ratio: 0.95 });
      await target.click({ trial: true });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(height).toBe(limits[1280]);
  }
});

for (const [mode, about] of [
  ["a writable", {}],
  ["a read-only", { read_only: true }],
  ["a CityHall", { cityhall_mode: true }],
] as const) {
  test(`${mode} dashboard's phone drawer shows the page's row and five under it whole, with the Sessions above`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { nav, row, at } = await open(page, "/session/sess-0", about);
    await page.getByTestId("topbar-menu").click();
    const names = ["Desks", ...ROWS.map(({ title, label }) => (label ? `${title}, ${label}` : title))];
    for (const name of names) {
      await expect(row(name)).toBeInViewport({ ratio: 1 });
      expect((await row(name).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await nav.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    const session = page.getByRole("link", { name: "Session 29", exact: false });
    await session.scrollIntoViewIfNeeded();
    await session.click({ trial: true });
    await expect(row("Releases, Paused")).toBeInViewport({ ratio: 1 });

    await row("Docs").click();
    await expect(at).toHaveText("docs");
    await expect(page.getByTestId("sidebar-drawer-scrim")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "At docs" })).toBeVisible();
  });
}
