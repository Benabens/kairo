import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chromium } from "playwright";
import { stripePriceShownOnPage } from "./steps/checkout.js";

describe("Checkout Stripe LIVE enregistré", () => {
  it("attend le total rendu dans le shadow DOM et reconnaît le code EUR", async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    try {
      await page.goto(new URL("./fixtures/stripe-checkout-live.html", import.meta.url).href);
      assert.equal(await stripePriceShownOnPage(page, 9, 1_000), true);
      assert.equal(await stripePriceShownOnPage(page, 79, 100), false);
    } finally {
      await browser.close();
    }
  });
});
