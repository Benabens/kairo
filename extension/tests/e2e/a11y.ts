/** Deux mesures d'accessibilité faites sur la page rendue (DESIGN.md : 4,5:1 au moins, 11 px au moins). */
import type { Page } from "@playwright/test";

/** Les textes visibles sous 4,5:1 de contraste sur leur fond réel, ou sous 11 px. Vide : tout est lisible. */
export function weakText(panel: Page): Promise<string[]> {
  return panel.evaluate(() => {
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (color: string): number[] => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
    const over = (top: number[], under: number[]) => { const a = top[3] / 255; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); };
    const background = (el: Element): number[] => {
      const chain: Element[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n);
      return chain.reduce((acc, n) => over(rgba(getComputedStyle(n).backgroundColor), acc), [0, 0, 0]);
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim()).map((n) => n.textContent!.trim()).join(" ");
      if (!text || !(el as HTMLElement).offsetParent || el.closest(".sr")) continue;
      const style = getComputedStyle(el);
      const bg = background(el), fg = over(rgba(style.color), bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 4.5 || parseFloat(style.fontSize) < 11) out.push(`${text.slice(0, 30)} : ${ratio.toFixed(2)}:1, ${style.fontSize}`);
    }
    return out;
  });
}

/** Nombre de contrôles sans nom accessible (bouton, liste, zone de texte, champ). */
export function unnamedControls(panel: Page): Promise<number> {
  return panel.evaluate(
    () => [...document.querySelectorAll("button, select, textarea, input:not([type=file])")].filter((el) => !(el.getAttribute("aria-label") || (el as HTMLElement).innerText?.trim() || (el as HTMLInputElement).labels?.length)).length,
  );
}
