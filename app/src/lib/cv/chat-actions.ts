"use server";

/**
 * « Mon CV » — actions serveur de la Discussion d'une Ligne (migration 198) : lire la Discussion,
 * envoyer un message (tapé ou dicté : seul le TEXTE arrive ici, jamais l'audio), relancer un tour,
 * retirer un message. Vercel n'appelle aucun modèle : le message part en file (`cv_chat`).
 *
 * Toujours sous la session du compte (RLS et droits de la 198). Sans compte (démonstration) : la
 * Discussion fictive, rien n'est écrit. Rien de ce qui est dit n'entre dans un journal.
 */
import { logEvent } from "../log";
import { deleteMessage, readThread, retryTurn, sendMessage, type Thread } from "./chat-db";
import { demoThread } from "./demo";
import { cvAccount as account, cvFailed, type Done } from "./server";

export type ThreadLoad = ({ ok: true } & Thread) | { ok: false; error: string };
const failed = (err: unknown, fallback: string) => cvFailed(err, fallback, "cv.chat.failed");

export async function loadThreadAction(lineId: string): Promise<ThreadLoad> {
  try {
    const me = await account();
    if (!me) return { ok: true, ...demoThread(String(lineId)) };
    return { ok: true, ...(await readThread(me.sb, String(lineId))) };
  } catch (err) {
    return failed(err, "La discussion n'a pas pu être lue. Recharge la page.");
  }
}

export async function sendMessageAction(lineId: string, text: string, via: "keyboard" | "voice"): Promise<({ ok: true; id: string }) | { ok: false; error: string }> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration n'envoie rien à Kairo." };
    const id = await sendMessage(me.sb, String(lineId), String(text ?? ""), via === "voice" ? "voice" : "keyboard");
    logEvent("info", "cv.chat.sent", { voice: via === "voice" });
    return { ok: true, id };
  } catch (err) {
    return failed(err, "Ton message n'est pas parti. Réessaie.");
  }
}

export async function retryTurnAction(lineId: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration n'envoie rien à Kairo." };
    await retryTurn(me.sb, String(lineId));
    return { ok: true };
  } catch (err) {
    return failed(err, "La relance n'est pas partie. Réessaie.");
  }
}

export async function deleteMessageAction(messageId: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: true }; // démonstration : l'écran garde le geste en mémoire
    await deleteMessage(me.sb, String(messageId));
    return { ok: true };
  } catch (err) {
    return failed(err, "Le message n'a pas été retiré. Réessaie.");
  }
}
