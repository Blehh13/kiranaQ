"use client";
import { useState } from "react";
import { Button } from "./ui";
/** Cursor paging: remembers where each page began, so Back works. */
export function usePager() { const [stack, set] = useState<string[]>([]); return { cursor: stack.at(-1), reset: () => set([]), bar: (next: string | null | undefined) => (stack.length || next ? <div className="flex items-center justify-between border-t border-line px-5 py-3"><Button size="sm" variant="outline" disabled={!stack.length} onClick={() => set(stack.slice(0, -1))}>Newer</Button><span className="text-sm text-muted">Page {stack.length + 1}</span><Button size="sm" variant="outline" disabled={!next} onClick={() => { if (next) set([...stack, next]); }}>Older</Button></div> : null) }; }
