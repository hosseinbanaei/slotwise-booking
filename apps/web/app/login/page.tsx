"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { DemoAccounts, type Persona } from "@/components/DemoAccounts";
import { Field, Form } from "@/components/ui";
import { api, useApi } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const { data: demo } = useApi<Persona[]>("/auth/demo");
  return (
    <AuthShell title="Sign in">
      <Form submit="Sign in" onSubmit={async (form) => {
        const { platform } = await api("/auth/login", "POST", Object.fromEntries(form));
        router.push(platform ? "/platform" : "/app");
      }}>
        <Field label="Email"><input className="input" name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password"><input className="input" name="password" type="password" autoComplete="current-password" required /></Field>
      </Form>
      <p className="mt-4 flex flex-wrap justify-between gap-2 text-sm font-semibold text-cobalt">
        <Link href="/forgot">Forgot your password?</Link>
        <Link href="/signup">Create a business account</Link>
      </p>
      {!!demo?.length && (
        <section aria-labelledby="demo-accounts" className="mt-6 border-t border-line pt-4">
          <h2 id="demo-accounts" className="mb-3 !text-lg">Demo accounts</h2>
          <DemoAccounts personas={demo} />
        </section>
      )}
    </AuthShell>
  );
}
