"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { compareByScore, KIND_TAG_LABELS, SPACES } from "@/lib/constants";
import { runScan } from "@/lib/scan";
import { useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import type { Opportunity } from "@/lib/types";

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const store = useAppStore();
  const state = useAppState();
  const { setSpace } = useSpace();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    function onOpen() {
      setOpen(true);
    }
    document.addEventListener("keydown", onKey);
    window.addEventListener("kairo:open-cmdk", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("kairo:open-cmdk", onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  // 14 000 opportunités : cmdk ne peut pas monter et filtrer tout le
  // catalogue à chaque frappe. On ne liste que les correspondances d'une
  // requête d'au moins 2 caractères, plafonnées, meilleurs scores d'abord.
  const opportunities = useMemo(
    () => Object.values(state.opportunities).sort(compareByScore),
    [state.opportunities],
  );
  const q = query.trim().toLowerCase();
  const matches =
    q.length >= 2
      ? opportunities
          .filter((o) => `${o.company} ${o.title}`.toLowerCase().includes(q))
          .slice(0, 40)
      : [];

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  function openOpportunity(opp: Opportunity) {
    const tracked = !!state.applications[opp.id];
    setSpace(opp.space);
    store.openDrawer(opp.id);
    router.push(tracked ? "/pipeline" : "/inbox");
  }

  if (!open) return null;

  return (
    <>
      <div className="cmdk-back" onClick={() => setOpen(false)} />
      <Command
        className="cmdk"
        label="Palette de commandes"
        loop
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        <Command.Input
          placeholder="Rechercher ou lancer une action…"
          autoFocus
          value={query}
          onValueChange={setQuery}
        />
        <Command.List className="cmdk-list">
          <Command.Empty className="cmdk-empty">Aucun résultat.</Command.Empty>

          <Command.Group heading="Navigation">
            <CmdItem label="Aller à Aujourd'hui" onSelect={() => run(() => router.push("/"))} go />
            <CmdItem label="Aller à l'Inbox" onSelect={() => run(() => router.push("/inbox"))} go />
            <CmdItem label="Aller au Pipeline" onSelect={() => run(() => router.push("/pipeline"))} go />
            <CmdItem label="Aller aux Réglages" onSelect={() => run(() => router.push("/reglages"))} go />
          </Command.Group>

          <Command.Group heading="Actions">
            <CmdItem label="Scanner maintenant" onSelect={() => run(() => runScan(store))} />
            {SPACES.map((s) => (
              <CmdItem
                key={s.id}
                label={`Espace : ${s.label}`}
                value={`espace ${s.label}`}
                onSelect={() => run(() => setSpace(s.id))}
              />
            ))}
          </Command.Group>

          <Command.Group heading="Opportunités">
            {matches.map((opp) => (
              <CmdItem
                key={opp.id}
                label={`${opp.company} — ${opp.title}`}
                value={`${opp.company} ${opp.title} ${KIND_TAG_LABELS[opp.kind]}`}
                hint={opp.score === null ? "—" : String(opp.score)}
                go
                onSelect={() => run(() => openOpportunity(opp))}
              />
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </>
  );
}

function CmdItem({
  label,
  value,
  hint,
  go,
  onSelect,
}: {
  label: string;
  value?: string;
  hint?: string;
  go?: boolean;
  onSelect: () => void;
}) {
  return (
    <Command.Item className="cmdk-item" value={value ?? label} onSelect={onSelect}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        {go ? <path d="M5 12h14m-6-6 6 6-6 6" /> : <path d="m13 2-9 13h7l-1 7 9-13h-7z" />}
      </svg>
      {label}
      {hint ? <span className="hint">{hint}</span> : null}
    </Command.Item>
  );
}
