import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-5 py-24">
      <h1>This page does not exist</h1>
      <p className="mt-3 text-muted">The address may be mistyped, or the page was removed.</p>
      <Link href="/" className="btn btn-primary mt-6">Go to the home page</Link>
    </main>
  );
}
