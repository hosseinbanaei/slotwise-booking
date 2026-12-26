"use client";
import { useRouter } from "next/navigation";
import { use } from "react";
import { AuthShell } from "@/components/AuthShell";
import { Field, Form } from "@/components/ui";
import { api } from "@/lib/api";

export default function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  return (
    <AuthShell title="Choose your password">
      <Form submit="Save and sign in" onSubmit={async (form) => { await api(`/auth/password/${token}`, "POST", Object.fromEntries(form)); router.push("/app"); }}>
        <Field label="New password" hint="At least 10 characters."><input className="input" name="password" type="password" required minLength={10} autoComplete="new-password" /></Field>
      </Form>
    </AuthShell>
  );
}
