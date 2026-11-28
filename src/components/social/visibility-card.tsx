"use client";
// Accord pour apparaître dans le classement (désactivé par défaut) : ce qui est partagé est dit.
import { useId, useState } from "react";

export function VisibilityCard({
  visible,
  onChange,
}: {
  visible: boolean;
  onChange: (visible: boolean) => void;
}) {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/social/visibility", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visible: next }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) onChange(next);
    else setError("L'enregistrement a échoué. Réessaie.");
  }

  return (
    <section
      aria-label="Visibilité"
      className="glass flex flex-col gap-2 rounded-3xl p-4 text-sm sm:p-5"
    >
      <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-base font-medium">Apparaître dans le classement</span>
        {/* Case à cocher native présentée en interrupteur : accessible au clavier. */}
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={visible}
          disabled={saving}
          onChange={(e) => toggle(e.target.checked)}
          className="peer h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-muted transition-colors before:block before:size-5 before:translate-x-0.5 before:rounded-full before:bg-background before:shadow before:transition-transform checked:bg-viz-series checked:before:translate-x-5.5 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
        />
      </label>
      <p className="text-muted-foreground">
        {visible
          ? "Les autres inscrits voient ton nom, ta photo Spotify, ton temps d'écoute, tes écoutes et tes tops. Jamais ton historique jour par jour."
          : "Désactivé : personne ne voit tes stats. Une fois activé, les autres inscrits qui l'ont activé aussi voient ton nom, ta photo Spotify, ton temps d'écoute, tes écoutes et tes tops (jamais ton historique jour par jour). Tu vois les leurs en retour."}
      </p>
      {error && <p className="text-destructive">{error}</p>}
    </section>
  );
}
