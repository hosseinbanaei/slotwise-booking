"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui";
import { api, errorText } from "@/lib/api";

export interface Persona { id: string; label: string; detail: string }

/** Public demo accounts, each entered with one click. */
export function DemoAccounts({ personas }: { personas: Persona[] }) {
  const router = useRouter();
  const [failure, setFailure] = useState<string>();
  const enter = async (persona: string) => {
    try {
      const { platform } = await api("/auth/demo", "POST", { persona });
      router.push(platform ? "/platform" : "/app");
    } catch (e) { setFailure(errorText(e)); }
  };
  return (
    <>
      <ul className="grid gap-2">
        {personas.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => enter(p.id)} className="w-full cursor-pointer rounded-lg border border-line p-4 text-left hover:border-cobalt">
              <span className="block font-semibold">Enter as {p.label.toLowerCase()}</span>
              <span className="block text-sm text-muted">{p.detail}</span>
            </button>
          </li>
        ))}
      </ul>
      <Alert message={failure} />
    </>
  );
}
