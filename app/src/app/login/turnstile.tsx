"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * Défi Cloudflare Turnstile, invisible la plupart du temps. Le jeton obtenu part avec le
 * formulaire (`captchaToken`) et Supabase le vérifie avant d'envoyer un e-mail. Un jeton ne
 * sert qu'une fois : `resetKey` change à chaque réponse du serveur et en redemande un.
 */
export function Turnstile({ siteKey, resetKey }: { siteKey: string; resetKey: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    const api = window.turnstile;
    if (!ready || !api || !box.current || widget.current) return;
    widget.current = api.render(box.current, {
      sitekey: siteKey,
      theme: "dark",
      language: "fr",
      size: "flexible",
      callback: (value: string) => setToken(value),
      "expired-callback": () => setToken(""),
      "error-callback": () => setToken(""),
    });
    return () => {
      if (widget.current) api.remove(widget.current);
      widget.current = null;
    };
  }, [ready, siteKey]);

  useEffect(() => {
    if (!widget.current) return;
    window.turnstile?.reset(widget.current);
    setToken("");
  }, [resetKey]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <div ref={box} className="login-captcha" />
      <input type="hidden" name="captchaToken" value={token} />
    </>
  );
}
