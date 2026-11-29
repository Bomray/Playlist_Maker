"use client";
// Pilote le Web Worker de stats : export déposé ou historique enregistré, calcul par période,
// enregistrement dans le compte et suppression.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type HistoryYear,
  type Period,
  periodBounds,
  type Play,
  type Selection,
} from "@/core/stats";
import { IDLE, ready, type StatsState, type TopsPage, type TopsQuery } from "./stats-state";
import { forgetWorker, reusableWorker, workerCache } from "./worker-cache";
import type { DataSource, WorkerRequest, WorkerResponse } from "./worker-protocol";

/** `userId` : compte connecté, `null` sans connexion. */
export function useStats(userId: string | null) {
  const loggedIn = userId !== null;
  const owner = userId ?? "";
  // Écoutes déjà chargées (retour sur la page) : prêt tout de suite. Sinon, connecté : on
  // commence directement par charger l'historique enregistré.
  const [state, setState] = useState<StatsState>(() => {
    const loaded = reusableWorker(owner) && workerCache.loaded;
    if (loaded) return ready(loaded, workerCache.period);
    return loggedIn ? { phase: "loading", source: "account", done: 0, total: null } : IDLE;
  });
  const workerRef = useRef<Worker | null>(null);
  const timeZone = useRef(Intl.DateTimeFormat().resolvedOptions().timeZone);
  // Période gardée d'un chargement à l'autre (ex. rechargement après un relevé automatique).
  const send = (msg: WorkerRequest) => workerRef.current?.postMessage(msg);
  const periodRef = useRef<Period>(workerCache.period);
  const selectionRef = useRef<Selection | null>(null);
  // Demandes au worker (tops, historique) en attente de réponse, par numéro.
  const pending = useRef(new Map<number, (msg: WorkerResponse) => void>());
  const nextRequest = useRef(1);

  /** Demande les stats de la page (et du détail ouvert) pour la période courante. */
  const computeAll = useCallback(() => {
    const base = {
      type: "compute",
      timeZone: timeZone.current,
      ...periodBounds(periodRef.current),
    } as const;
    send({ ...base, target: "main" });
    if (selectionRef.current) send({ ...base, target: "detail", selection: selectionRef.current });
  }, []);

  const onMessage = useCallback(
    (msg: WorkerResponse) => {
      switch (msg.type) {
        case "progress":
          setState((s) => (s.phase === "loading" ? { ...s, done: msg.done, total: msg.total } : s));
          break;
        case "loaded": {
          const { type, ...rest } = msg;
          void type;
          workerCache.loaded = rest;
          workerCache.loadedAt = msg.since;
          artistsSince.current = 0;
          setState({
            ...ready(rest, periodRef.current),
            detail: selectionRef.current ? { selection: selectionRef.current, stats: null } : null,
          } as StatsState);
          computeAll();
          break;
        }
        case "accountEmpty":
          setState({ ...IDLE, accountEmpty: true });
          break;
        case "stats":
          setState((s) => {
            if (s.phase !== "ready") return s;
            if (msg.target === "main") return { ...s, stats: msg.stats };
            return s.detail ? { ...s, detail: { ...s.detail, stats: msg.stats } } : s;
          });
          break;
        case "tops":
        case "artistsRefreshed":
        case "historyTree":
        case "historyDay":
          pending.current.get(msg.requestId)?.(msg);
          pending.current.delete(msg.requestId);
          break;
        case "uploadProgress":
          setState((s) =>
            s.phase === "ready"
              ? { ...s, upload: { status: "sending", sent: msg.sent, total: msg.total } }
              : s,
          );
          break;
        case "queued":
          setState((s) =>
            s.phase === "ready" ? { ...s, upload: { status: "queued", jobId: msg.jobId } } : s,
          );
          break;
        case "uploaded":
          setState((s) =>
            s.phase === "ready"
              ? { ...s, upload: { status: "done", received: msg.received, inserted: msg.inserted } }
              : s,
          );
          break;
        case "error":
          if (msg.during === "upload") {
            setState((s) =>
              s.phase === "ready" ? { ...s, upload: { status: "error", message: msg.message } } : s,
            );
          } else {
            setState({ ...IDLE, error: msg.message });
          }
          break;
      }
    },
    [computeAll],
  );

  /** Démarre un worker vide et lui envoie une première demande (sans toucher à l'état). */
  /** Branche les réponses d'un worker sur ce composant. */
  const attach = useCallback(
    (worker: Worker) => {
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => onMessage(event.data);
      worker.onerror = (e) => {
        console.error("Worker de stats arrêté", e);
        forgetWorker();
        setState({
          ...IDLE,
          error: "Le traitement a échoué (mémoire insuffisante ?). Réessaie sur un ordinateur.",
        });
      };
    },
    [onMessage],
  );

  const spawn = useCallback(
    (first: WorkerRequest) => {
      forgetWorker();
      // Syntaxe reconnue par Turbopack/webpack : le worker est compilé comme un fichier à part.
      const worker = new Worker(new URL("./stats.worker.ts", import.meta.url), { type: "module" });
      Object.assign(workerCache, { worker, owner, loaded: null });
      attach(worker);
      worker.postMessage(first);
    },
    [attach, owner],
  );

  const start = useCallback(
    (first: WorkerRequest, source: DataSource) => {
      setState({ phase: "loading", source, done: 0, total: null });
      spawn(first);
    },
    [spawn],
  );

  const load = useCallback((files: File[]) => start({ type: "load", files }, "file"), [start]);
  const loadAccount = useCallback(
    () => start({ type: "loadAccount", userId: owner }, "account"),
    [start, owner],
  );

  // Connecté : l'état initial est déjà « chargement », il suffit de lancer le worker.
  // Retour sur la page : on rebranche le worker gardé en mémoire et on recalcule.
  useEffect(() => {
    const kept = reusableWorker(owner);
    if (kept) {
      attach(kept);
      computeAll();
    } else if (loggedIn) spawn({ type: "loadAccount", userId: owner });
    else forgetWorker();
    // En quittant la page, le worker reste en mémoire (sans destinataire) pour le retour.
    return () => {
      if (workerRef.current) workerRef.current.onmessage = null;
    };
  }, [loggedIn, owner, spawn, attach, computeAll]);

  const selectPeriod = useCallback(
    (period: Period) => {
      periodRef.current = period;
      workerCache.period = period;
      setState((s) =>
        s.phase === "ready"
          ? { ...s, period, detail: s.detail && { ...s.detail, stats: null } }
          : s,
      );
      computeAll();
    },
    [computeAll],
  );

  /** Ouvre (ou ferme, avec `null`) la page d'un artiste, d'un album ou d'un titre. */
  const showDetail = useCallback((selection: Selection | null) => {
    selectionRef.current = selection;
    setState((s) =>
      s.phase === "ready" ? { ...s, detail: selection && { selection, stats: null } } : s,
    );
    if (selection) {
      send({
        type: "compute",
        target: "detail",
        timeZone: timeZone.current,
        selection,
        ...periodBounds(periodRef.current),
      });
    }
  }, []);

  /** Une page des tops complets de la période courante. */
  const requestTops = useCallback(
    (q: TopsQuery) =>
      new Promise<TopsPage>((resolve) => {
        const requestId = nextRequest.current++;
        pending.current.set(requestId, (msg) => msg.type === "tops" && resolve(msg));
        send({
          type: "tops",
          requestId,
          timeZone: timeZone.current,
          ...periodBounds(periodRef.current),
          ...q,
        });
      }),
    [],
  );

  /** Historique de la période courante : arbre des jours, puis écoutes d'un jour. */
  const requestHistory = useCallback(
    () =>
      new Promise<HistoryYear[]>((resolve) => {
        const requestId = nextRequest.current++;
        pending.current.set(requestId, (m) => m.type === "historyTree" && resolve(m.years));
        send({
          type: "historyTree",
          requestId,
          timeZone: timeZone.current,
          ...periodBounds(periodRef.current),
        });
      }),
    [],
  );
  const requestDay = useCallback(
    (day: string) =>
      new Promise<Play[]>((resolve) => {
        const requestId = nextRequest.current++;
        pending.current.set(requestId, (m) => m.type === "historyDay" && resolve(m.plays));
        send({ type: "historyDay", requestId, day, timeZone: timeZone.current });
      }),
    [],
  );

  // Heure (serveur) de la dernière mise à jour des featurings ; 0 = depuis le chargement.
  const artistsSince = useRef(0);
  /** Featurings complétés en base depuis la dernière fois : appliqués puis stats recalculées. */
  const refreshArtists = useCallback(
    () =>
      new Promise<number>((resolve) => {
        const requestId = nextRequest.current++;
        pending.current.set(requestId, (m) => {
          if (m.type !== "artistsRefreshed") return;
          artistsSince.current = m.now;
          if (m.updated > 0) computeAll();
          resolve(m.updated);
        });
        // Première fois : tout ce qui a changé depuis le chargement de l'historique (marge d'1 min).
        const since = artistsSince.current || workerCache.loadedAt - 60_000;
        send({ type: "refreshArtists", requestId, since });
      }),
    [computeAll],
  );

  const upload = useCallback(() => {
    setState((s) =>
      s.phase === "ready" ? { ...s, upload: { status: "sending", sent: 0, total: s.plays } } : s,
    );
    send({ type: "upload" });
  }, []);

  /** Supprime tout l'historique enregistré (après confirmation dans l'interface). */
  const deleteAccountData = useCallback(async (): Promise<string | null> => {
    const res = await fetch("/api/stats/history", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return "La suppression a échoué. Réessaie.";
    const { deleted } = (await res.json()) as { deleted: number };
    forgetWorker();
    workerRef.current = null;
    setState({
      ...IDLE,
      accountEmpty: true,
      notice: `${deleted.toLocaleString("fr-FR")} écoutes supprimées de ton compte.`,
    });
    return null;
  }, []);

  const reset = useCallback(() => {
    forgetWorker();
    workerRef.current = null;
    setState(IDLE);
  }, []);

  return {
    state,
    load,
    loadAccount,
    selectPeriod,
    showDetail,
    requestTops,
    requestHistory,
    requestDay,
    refreshArtists,
    upload,
    deleteAccountData,
    reset,
  };
}
