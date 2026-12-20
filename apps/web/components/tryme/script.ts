/** What a tour is made of. Scripts are plain data, so the page that lists them can count them without loading any screens. */

/** A CSS selector, or a selector plus words the element must contain. The innermost match wins; the third part looks inside it. */
export type Find = string | readonly [selector: string, words: string, inside?: string];
/** Something the tour does on the screen, so people see a result and not only a picture of a form. */
export type Act = { click: Find } | { type: Find; text: string };
export type Place = "left" | "right" | "top" | "bottom";
export interface Stop { at: Find; title: string; body: string; place?: Place; run?: readonly Act[] }
export interface Screen { id: string; name: string; path: string; chapter: string; /** The moment in the recording */ scene: string; /** The real page to show */ view: string; /** Public pages have no app menu around them */ bare?: boolean; stops: readonly Stop[] }
export type SideId = "shop" | "customer" | "rider";
export interface Script {
  id: SideId; href: string; person: string; place: string; role: string; cta: string;
  /** For the picker */ pitch: string; does: readonly string[];
  intro: { title: string; body: string }; outro: { title: string; body: string; as: "shopkeeper" | "customer" | "rider"; join: string };
  chapters: readonly { id: string; label: string }[]; screens: readonly Screen[];
}

export const count = (s: Script) => s.screens.reduce((n, x) => n + x.stops.length, 0);
/** Reading time at an easy pace, plus a few seconds to look at each screen. */
export const minutes = (s: Script) => Math.max(1, Math.round(s.screens.flatMap((x) => x.stops).reduce((t, x) => t + `${x.title} ${x.body}`.split(" ").length / 200 + 5 / 60, 0)));
