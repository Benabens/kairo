import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chromium } from "playwright";
import { stripePriceShownOnPage, switchStripeToEur } from "./steps/checkout.js";

describe("Checkout Stripe LIVE enregistré", () => {
  it("lit le total et la frame de paiement du Checkout réellement observé", async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    try {
      await page.goto(new URL("./fixtures/stripe-checkout-live.html", import.meta.url).href);
      assert.equal(await stripePriceShownOnPage(page, 9, 1_000), true);
      assert.equal(await stripePriceShownOnPage(page, 79, 100), false);
      assert.equal(await switchStripeToEur(page), true);
      assert.equal(await page.frames()[1]?.getByRole("radio", { name: "EUR" }).isChecked(), true);
    } finally {
      await browser.close();
    }
  });
});
