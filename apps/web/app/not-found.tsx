import { ButtonLink } from "@/components/ui";
export default function NotFound() {
  return <main className="mx-auto grid min-h-dvh max-w-md place-content-center px-6 text-center"><h1 className="text-3xl">This page does not exist</h1><p className="mt-2 text-muted">The link may be old, or the item may have been removed.</p><div className="mt-6 flex justify-center gap-2"><ButtonLink href="/app">Open the app</ButtonLink><ButtonLink href="/" variant="outline">Home page</ButtonLink></div></main>;
}
