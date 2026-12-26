"use client";
import { useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { Alert, Field, Form } from "@/components/ui";
import { api } from "@/lib/api";

export default function Forgot() {
  const [sent, setSent] = useState<string>();
  return (
    <AuthShell title="Reset your password">
      {sent ? <Alert tone="good" message={sent} /> : (
        <Form submit="Email me a reset link" onSubmit={async (form) => setSent((await api("/auth/forgot", "POST", Object.fromEntries(form))).message)}>
          <Field label="Email"><input className="input" name="email" type="email" required autoComplete="email" /></Field>
        </Form>
      )}
    </AuthShell>
  );
}
