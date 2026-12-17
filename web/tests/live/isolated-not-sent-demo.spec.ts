import { devices, type WebSocketRoute } from "@playwright/test";
import { test, expect } from "../helpers/liveTest";
import { seedSessionViaAoeAdd } from "../helpers/aoeServe";
import { clickSidebarSession, openMobileSidebar } from "../helpers/sidebar";

test.use({ ...devices["iPhone 13"], video: "on" });

test("refuses typing during reconnect without replay and clears the notice once control returns", async ({
  page,
  spawnServe,
}) => {
  const title = "Terminal reconnect";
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
  let first: WebSocketRoute | undefined;
  let second: WebSocketRoute | undefined;
  let connected = 0;
  await page.routeWebSocket(/\/sessions\/[^/]+\/live-ws(\?.*)?$/, (route) => {
    if (!first) {
      first = route;
      ++connected;
      route.connectToServer();
    } else if (!second) {
      // Hold the second upgrade until the refusal is visible, without sending any synthetic messages.
      second = route;
    } else {
      ++connected;
      route.connectToServer();
    }
  });
  await page.goto(serve.baseUrl);
  await openMobileSidebar(page);
  await clickSidebarSession(page, title);
  const terminal = page.locator('[data-term="agent"] [data-live-terminal]');
  const content = terminal.locator("[data-live-content]");
  await expect(content).toContainText("Terminal ready.", { timeout: 30_000 });
  await terminal.click();
  await page.keyboard.type("before");
  await page.keyboard.press("Enter");
  await expect(content).toContainText("Received: before");
  await first!.close({ code: 1012, reason: "diagnostic transport interruption" });
  await expect.poll(() => second !== undefined, { intervals: [20, 50, 100] }).toBe(true);
  await page.keyboard.type("q");
  const notice = page.locator("[data-live-control-strip]").getByRole("status");
  await expect(notice).toContainText("Not sent");

  // Keep the already-asserted notice legible in the recording, then allow real traffic again.
  await new Promise((resolve) => setTimeout(resolve, 600));
  ++connected;
  second!.connectToServer();
  await expect(notice).toHaveCount(0);
  await page.keyboard.type("after");
  await page.keyboard.press("Enter");
  await expect(content).toContainText("Received: after");
  await expect(content).not.toContainText("Received: qafter");
  expect(connected).toBe(2);
});
