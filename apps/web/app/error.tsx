"use client";
import { Button } from "@/components/ui";
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="mx-auto grid min-h-dvh max-w-md place-content-center px-6 text-center"><h1 className="text-3xl">This page stopped working</h1><p className="mt-2 text-muted">Nothing you saved is lost.{error.digest ? ` Reference ${error.digest}.` : ""}</p><div className="mt-6"><Button onClick={reset}>Try again</Button></div></main>;
}
