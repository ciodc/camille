import { expect, test, type Page } from "@playwright/test";

const subject = { subjectId: "e2e-user", permissions: ["user.read", "operations.read"] };

/** Fulfils the shell's identity endpoint. Without it the shell is correctly signed out. */
async function signIn(page: Page, permissions: string[] = subject.permissions) {
  await page.route("**/session", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...subject, permissions }) })
  );
}

test("master owns navigation and mounts isolated React and Vue roots", async ({ page }) => {
  await signIn(page);
  await page.goto("/react/users");
  await expect(page.getByText("Camille Master")).toBeVisible();
  await expect(page.getByText("React project").first()).toBeVisible();
  expect(await page.locator(".subapp-slot").evaluateAll((hosts) => hosts.map((host) => Boolean(host.shadowRoot)))).toEqual([true, false]);
  await page.getByRole("button", { name: "Inspect" }).first().click();
  await page.getByText("Vue project").first().click();
  await expect(page).toHaveURL(/\/vue\/users$/);
  expect(await page.locator(".subapp-slot").evaluateAll((hosts) => hosts.map((host) => Boolean(host.shadowRoot)))).toEqual([true, true]);
  await expect(page.getByText("Open ORD-1042 · Acme Pte Ltd", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/react\/users$/);
});

test("deep links resolve directly to the requested MicroApp route", async ({ page }) => {
  await signIn(page);
  await page.goto("/vue/users");
  await expect(page).toHaveURL(/\/vue\/users$/);
  await expect(page.getByText("Vue project").first()).toBeVisible();
  // Only the deep-linked application is mounted; the other slot stays empty.
  expect(await page.locator(".subapp-slot").evaluateAll((hosts) => hosts.map((host) => Boolean(host.shadowRoot)))).toEqual([false, true]);
});

test("grants nothing when identity cannot be established", async ({ page }) => {
  await page.route("**/session", (route) => route.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
  await page.goto("/react/users");
  await expect(page.getByText("Signed out — no permissions granted")).toBeVisible();
  await expect(page.getByText(/not authorized/)).toBeVisible();
  // The denied route must not mount the application.
  expect(await page.locator(".subapp-slot").evaluateAll((hosts) => hosts.map((host) => Boolean(host.shadowRoot)))).toEqual([false, false]);
});

test("withholds a route the subject lacks permission for", async ({ page }) => {
  await signIn(page, ["user.read"]);
  await page.goto("/react/users");
  await expect(page.getByText("React project").first()).toBeVisible();
  await page.getByText("Vue project").first().click();
  await expect(page.getByText(/not authorized/)).toBeVisible();
});
