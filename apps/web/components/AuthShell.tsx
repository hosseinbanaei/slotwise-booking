import { Logo } from "./ui";

export function AuthShell({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <Logo />
      <h1 className="mt-10">{title}</h1>
      {intro && <p className="mt-2 text-muted">{intro}</p>}
      <div className="panel mt-6">{children}</div>
    </main>
  );
}
