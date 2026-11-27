"use client";

/**
 * « Mon CV » côté écran : les lignes, où elles vivent, et les gestes. Chaque geste s'applique
 * tout de suite à l'écran puis part au serveur ; un échec remet l'état d'avant et le dit.
 * Tant qu'une ligne attend sa proposition, la page relit la base toutes les 8 secondes.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  deleteLineAction,
  requestSheetsAction,
  saveSheetAction,
  saveSplitAction,
  updateLineAction,
  type CvLoad,
  type CvMode,
} from "@/lib/cv/actions";
import { read } from "@/lib/read";
import type { ChatState } from "@/lib/cv/chat-db";
import type { CvRow } from "@/lib/cv/db";
import type { Sheet } from "@/lib/cv/sheet";
import type { DraftLine } from "@/lib/cv/split";

const POLL_MS = 8000;

export interface CvState {
  ready: boolean;
  error: string | null;
  mode: CvMode;
  hasPdf: boolean;
  lines: CvRow[];
  /** L'état de la Discussion de chaque Ligne (198) ; `chatOpen` faux sans la 198 : l'ancienne fiche reste. */
  chats: Record<string, ChatState>;
  chatOpen: boolean;
}

export const isPending = (l: CvRow): boolean => Boolean(l.requestedAt) && (!l.proposalAt || l.proposalAt < l.requestedAt!);

/**
 * `preloaded` : la lecture lancée par la page serveur dès la requête (chantier perf-donnees, 27/11) —
 * elle part avec l'écran au lieu d'attendre son montage, et un écran repris du cache des écrans
 * (30 s) s'affiche sans squelette. Prise une fois ; ensuite, ou si elle échoue, on relit.
 */
export function useCv(preloaded?: Promise<CvLoad>) {
  const [state, setState] = useState<CvState>({ ready: false, error: null, mode: "demo", hasPdf: false, lines: [], chats: {}, chatOpen: false });
  const live = useRef(state);
  live.current = state;
  const first = useRef(preloaded);

  const reload = useCallback(async (scope: "all" | "queue" = "all") => {
    const taken = first.current;
    first.current = undefined;
    // Promesse reçue du serveur : un « thenable » de React, refait en vraie promesse.
    const got = taken ? await Promise.resolve(taken).catch(() => read("cv")) : await read("cv");
    if (scope === "queue") {
      // Relecture de la file : seules les colonnes du worker sont reprises. La fiche et le texte
      // restent ceux de l'écran — une relecture tombée pendant un enregistrement ne remet jamais
      // l'ancienne fiche sous les doigts de la personne.
      if (!got.ok) return;
      const fresh = new Map(got.lines.map((l) => [l.id, l]));
      setState((s) => ({
        ...s,
        lines: s.lines.map((l) => {
          const f = fresh.get(l.id);
          return f ? { ...l, proposal: f.proposal, proposalAt: f.proposalAt, requestedAt: f.requestedAt, proposalError: f.proposalError, proposalRetryAt: f.proposalRetryAt } : l;
        }),
      }));
      return;
    }
    if (got.ok) setState({ ready: true, error: null, mode: got.mode, hasPdf: got.hasPdf, lines: got.lines, chats: got.chats, chatOpen: got.chatOpen });
    else setState((s) => ({ ...s, ready: true, error: got.error }));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const waiting = state.mode === "db" && state.lines.some(isPending);
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload("queue");
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [waiting, reload]);

  const patchLine = (id: string, patch: Partial<CvRow>) =>
    setState((s) => ({ ...s, lines: s.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  const saveSheet = useCallback(async (id: string, sheet: Sheet): Promise<boolean> => {
    const before = live.current.lines.find((l) => l.id === id)?.sheet;
    patchLine(id, { sheet });
    const res = await saveSheetAction(id, sheet);
    if (!res.ok) {
      if (before) patchLine(id, { sheet: before });
      toast.error(res.error);
      return false;
    }
    return true;
  }, []);

  const updateText = useCallback(async (id: string, text: string) => {
    const before = live.current.lines.find((l) => l.id === id)?.text;
    patchLine(id, { text });
    const res = await updateLineAction(id, text);
    if (!res.ok) {
      if (before !== undefined) patchLine(id, { text: before });
      toast.error(res.error);
    }
  }, []);

  const removeLine = useCallback(async (id: string) => {
    const before = live.current.lines;
    setState((s) => ({ ...s, lines: s.lines.filter((l) => l.id !== id).map((l) => (l.parentId === id ? { ...l, parentId: null } : l)) }));
    const res = await deleteLineAction(id);
    if (!res.ok) {
      setState((s) => ({ ...s, lines: before }));
      toast.error(res.error);
    }
  }, []);

  const request = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const before = live.current.lines;
    const now = new Date().toISOString();
    setState((s) => ({ ...s, lines: s.lines.map((l) => (ids.includes(l.id) ? { ...l, requestedAt: now, proposalError: null } : l)) }));
    const res = await requestSheetsAction(ids);
    if (!res.ok) {
      setState((s) => ({ ...s, lines: before }));
      toast.error(res.error);
      return;
    }
    toast.success(ids.length === 1 ? "Proposition demandée." : `Proposition demandée pour ${ids.length} lignes.`);
  }, []);

  const saveSplit = useCallback(
    async (drafts: DraftLine[]): Promise<boolean> => {
      const res = await saveSplitAction(drafts);
      if (!res.ok) {
        toast.error(res.error);
        return false;
      }
      setState({ ready: true, error: null, mode: res.mode, hasPdf: res.hasPdf, lines: res.lines, chats: res.chats, chatOpen: res.chatOpen });
      toast.success(`Découpage enregistré : ${res.lines.filter((l) => !l.retiredAt).length} lignes.`);
      return true;
    },
    [],
  );

  /** La Discussion d'une Ligne a changé (lue, en file, répondue) : son repère suit. */
  const setChat = useCallback((lineId: string, chat: ChatState | null) => {
    setState((s) => {
      const chats = { ...s.chats };
      if (chat) chats[lineId] = chat;
      else delete chats[lineId];
      return { ...s, chats };
    });
  }, []);

  /** Démonstration : le découpage reste à l'écran, rien n'est écrit. */
  const setDemoLines = useCallback((lines: CvRow[]) => setState((s) => ({ ...s, lines })), []);

  return { state, reload, saveSheet, updateText, removeLine, request, saveSplit, setDemoLines, setChat };
}
