/**
 * Constat du 07/10 sur un vrai formulaire React de Greenhouse (témoin rejoué hors ligne) : quels
 * événements SYNTHÉTIQUES ouvrent sa liste. Ni « focus + flèche bas » (la voie de
 * react-select-event), ni `mousedown` seul : il faut un `click`. C'est ce que le pilote
 * `react_select` envoie (src/page/drivers/react_select.ts). Si Greenhouse change, ce test le dit.
 */
import { expect, test } from "@playwright/test";
import { OFFLINE_ARGS, replay } from "./replay";
test.use({ launchOptions: { args: OFFLINE_ARGS }, serviceWorkers: "block" });
test("quelles séquences synthétiques ouvrent la vraie liste Greenhouse", async ({ page }) => {
  const live = await replay(page.context(), process.env.WITNESS ?? "pinterest-swe-intern-zurich");
  await page.goto(live.url);
  await page.waitForFunction(() => { const i = document.querySelector("#application-form input:not([type=hidden])"); return !!i && Object.keys(i).some((k) => k.startsWith("__reactProps$")); });
  const result = await page.evaluate(async () => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const id = "country";
    const input = document.getElementById(id) as HTMLInputElement;
    const control = input.closest(".select__control")!;
    const box = () => document.getElementById(`react-select-${id}-listbox`);
    const any = () => document.querySelector("[role=listbox]")?.id ?? null;
    const mouse = (el: Element, type: string) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, button: 0, view: window }));
    const pointer = (el: Element, type: string) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }));
    const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, key: k, code: k, keyCode: k === "ArrowDown" ? 40 : 27 }));
    const focusEv = (el: Element) => { el.dispatchEvent(new FocusEvent("focus", { bubbles: false, composed: true })); el.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true })); };
    const close = async () => { key(input, "Escape"); input.blur(); mouse(document.body, "mousedown"); await sleep(150); };
    const out: Record<string, unknown> = { reactProps: Object.keys(input).filter((k) => k.startsWith("__react")), handlers: Object.keys((input as any)[Object.keys(input).find((k) => k.startsWith("__reactProps$"))!] ?? {}) };
    const tries: Record<string, () => void | Promise<void>> = {
      "a focus+ArrowDown synthétiques": () => { focusEv(input); key(input, "ArrowDown"); },
      "b mousedown sur le cadre": () => { mouse(control, "mousedown"); },
      "c mousedown+mouseup+click sur le cadre": () => { mouse(control, "mousedown"); mouse(control, "mouseup"); mouse(control, "click"); },
      "d pointerdown/up + souris sur le cadre": () => { pointer(control, "pointerdown"); mouse(control, "mousedown"); pointer(control, "pointerup"); mouse(control, "mouseup"); mouse(control, "click"); },
      "e vrai focus() puis ArrowDown": () => { input.focus(); key(input, "ArrowDown"); },
      "f click sur « Toggle flyout »": () => { const b = control.querySelector("button")!; mouse(b, "mousedown"); mouse(b, "mouseup"); mouse(b, "click"); },
      "g vrai focus() puis mousedown sur le cadre": () => { input.focus(); mouse(control, "mousedown"); },
      "h click sur le champ": () => { mouse(input, "mousedown"); mouse(input, "mouseup"); mouse(input, "click"); },
    };
    for (const [name, run] of Object.entries(tries)) {
      await close();
      await run();
      await sleep(400);
      out[name] = { listbox: !!box(), autre: any(), options: box()?.querySelectorAll("[role=option]").length ?? 0, expanded: input.getAttribute("aria-expanded"), actif: document.activeElement?.id };
    }
    return out;
  });
  const opens = Object.fromEntries(Object.entries(result).filter(([k]) => /^[a-h] /.test(k)).map(([k, v]) => [k[0], (v as { listbox: boolean }).listbox]));
  expect(opens).toEqual({ a: false, b: false, c: true, d: true, e: false, f: true, g: false, h: true });
});
