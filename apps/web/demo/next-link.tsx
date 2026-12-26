/** A plain anchor: main.tsx turns clicks on any same-origin link into client navigation. */
export default function Link(props: React.ComponentProps<"a">) {
  return <a {...props} />;
}
