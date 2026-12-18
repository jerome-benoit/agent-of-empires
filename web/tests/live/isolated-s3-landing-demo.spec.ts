import { spawnSync } from "node:child_process";
import { devices, type WebSocketRoute } from "@playwright/test";
import { test, expect } from "../helpers/liveTest";
import { seedSessionViaAoeAdd } from "../helpers/aoeServe";
import { clickSidebarSession, openMobileSidebar } from "../helpers/sidebar";

test.use({ ...devices["iPhone 13"], video: "on" });

test("refuses typing during reconnect and when tmux disables input", async ({ page, spawnServe }) => {
  const title = "terminal-reconnect";
  const serve = await spawnServe({
    seedFn: seedSessionViaAoeAdd({
      title,
      agentScript: `#!/bin/bash
stty -echo
printf 'Terminal ready.\n'
while IFS= read -r line; do printf 'Received: %s\n' "$line"; done
`,
    }),
  });
  const tmux = (...args: string[]) => {
    const result = spawnSync("tmux", ["-S", serve.tmuxSocket, ...args], {
      env: serve.env, encoding: "utf8", timeout: 5000,
    });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  let first: WebSocketRoute | undefined;
  let firstServer: WebSocketRoute | undefined;
  let redialEntered = false;
  let replacementOwns = false;
  let releaseRedial!: () => void;
  const redialGate = new Promise<void>((resolve) => { releaseRedial = resolve; });
  await page.routeWebSocket(/\/sessions\/[^/]+\/live-ws(\?.*)?$/, async (route) => {
    if (!first) {
      first = route;
      firstServer = route.connectToServer();
      return;
    }
    if (!redialEntered) {
      redialEntered = true;
      // Do not return or Playwright opens a synthetic socket before the real handshake.
      await redialGate;
    }
    route.connectToServer().onMessage((frame) => {
      if (typeof frame === "string" && frame.includes('"type":"size_owner"')) {
        replacementOwns = JSON.parse(frame).is_owner === true;
      }
      route.send(frame);
    });
  });
  await page.goto(serve.baseUrl);
  await openMobileSidebar(page);
  await clickSidebarSession(page, title);
  const terminal = page.locator('[data-term="agent"] [data-live-terminal]');
  const content = terminal.locator("[data-live-content]");
  const notice = page.locator("[data-live-control-strip]").getByRole("status");
  await expect(content).toContainText("Terminal ready.", { timeout: 30_000 });
  const tmuxPane = tmux("list-panes", "-a", "-F", "#{pane_id}");
  expect(tmuxPane).toMatch(/^%\d+$/);
  await terminal.click();
  await page.keyboard.type("before");
  await page.keyboard.press("Enter");
  await expect(content).toContainText("Received: before");

  await Promise.all([
    first!.close({ code: 1012, reason: "diagnostic transport interruption" }),
    firstServer!.close({ code: 1012, reason: "diagnostic transport interruption" }),
  ]);
  try {
    await expect.poll(() => redialEntered, { intervals: [20, 50, 100] }).toBe(true);
    await page.keyboard.type("q");
    await expect(notice).toContainText("Not sent");
    await expect(page.getByText("Reconnecting…", { exact: true })).toBeVisible();
    await expect(page.getByText("Not sent", { exact: false })).toHaveCount(0);
    // Keep the real banner legible before letting the server accept the redial.
    await page.waitForTimeout(1000);
  } finally {
    releaseRedial();
  }
  const takeControl = page.locator("[data-live-take-control]");
  await expect.poll(async () => replacementOwns || (await takeControl.isVisible())).toBe(true);
  if (!replacementOwns) await takeControl.click();
  await expect.poll(() => replacementOwns).toBe(true);
  await terminal.click();

  tmux("select-pane", "-d", "-t", tmuxPane);
  await page.keyboard.type("x");
  await expect(notice).toContainText("Terminal input was not confirmed.");
  await expect(takeControl).toHaveCount(0);
  await page.waitForTimeout(1000);
  tmux("select-pane", "-e", "-t", tmuxPane);
  await page.keyboard.type("after");
  await page.keyboard.press("Enter");
  await expect(content).toContainText("Received: after");
  await expect(content).not.toContainText(/Received: [qx]/);
  await page.waitForTimeout(1000);
});
