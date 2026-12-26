"use client";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { DemoAccounts, type Persona } from "@/components/DemoAccounts";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { browserDemo } from "@/lib/demo";

export default function Demo() {
  const { data, error } = useApi<Persona[]>("/auth/demo");
  return (
    <AuthShell title="Step into a demo business" intro={`Pick who you want to be. Payments are simulated, no email is sent, and the data resets daily. ${browserDemo ? "Your copy stays in this browser." : "Others share it, so leave real personal details out."}`}>
      {!data ? <Loading error={error} /> : data.length === 0 ? <p>The demo is turned off on this server.</p> : <DemoAccounts personas={data} />}
      <p className="mt-4 text-sm">To see the customer side, <Link className="font-semibold text-cobalt underline" href="/b/marigold-salon">book at Marigold & Co.</Link></p>
    </AuthShell>
  );
}
