"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { Field, Form } from "@/components/ui";
import { api } from "@/lib/api";

export default function Signup() {
  const router = useRouter();
  return (
    <AuthShell title="Set up your business" intro="14 days on the Studio plan, no card. Services and opening hours come next.">
      <Form submit="Create my workspace" onSubmit={async (form) => {
        await api("/auth/signup", "POST", { ...Object.fromEntries(form), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        router.push("/app/welcome");
      }}>
        <Field label="Business name"><input className="input" name="businessName" required minLength={2} maxLength={80} autoComplete="organization" /></Field>
        <Field label="What kind of business?">
          <select className="input" name="category" defaultValue="salon">
            <option value="salon">Beauty or hair salon</option>
            <option value="clinic">Clinic</option>
            <option value="wellness">Wellness studio</option>
            <option value="other">Something else by appointment</option>
          </select>
        </Field>
        <Field label="Your name"><input className="input" name="name" required minLength={2} autoComplete="name" /></Field>
        <Field label="Email"><input className="input" name="email" type="email" required autoComplete="email" /></Field>
        <Field label="Password" hint="At least 10 characters."><input className="input" name="password" type="password" required minLength={10} autoComplete="new-password" /></Field>
      </Form>
      <p className="mt-4 text-sm">Already registered? <Link href="/login" className="font-semibold text-cobalt">Sign in</Link></p>
    </AuthShell>
  );
}
