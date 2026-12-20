import type { Script } from "../script";

export const rider: Script = {
  id: "rider", href: "/tryme/rider", person: "Suresh Kumar", place: "Malleshwaram lane", role: "Rider", cta: "Start riding",
  pitch: "Two orders, four shops and two doors in one loop. The next stop is always the biggest thing on the screen.",
  does: ["Read a trip at a glance", "Collect from four shops", "Sign a delivery at the door", "See your month"],
  intro: { title: "Ride one loop, carry two orders", body: "You are on duty in Malleshwaram and the lane has just given you a trip. You will collect from four shops and deliver to two doors." },
  outro: { title: "Two orders, one loop", body: "You never had to work out the route, and you have a signed record if anyone asks.", as: "rider", join: "Ride for my street" },
  chapters: [{ id: "ride", label: "The ride" }, { id: "door", label: "At the door" }, { id: "record", label: "Your record" }],
  screens: [
    { id: "ready", name: "My trips", path: "/app/rider", chapter: "ride", scene: "ready", view: "rider", stops: [
      { at: ["label", "On duty"], place: "bottom", title: "You decide when you work", body: "Switch this off and the lane stops planning trips for you." },
      { at: ["section", "Stop 1 of 6"], title: "One stop at a time", body: "Where to go, what to collect, and whether the shop has packed it. It is sized to read at arm's length." },
      { at: ["section", "Collect at Sharma General"], title: "The whole loop", body: "Four shops, then two doors. Both orders ride in one bag, and the order of stops is already worked out." },
    ] },
    { id: "started", name: "On a trip", path: "/app/rider", chapter: "ride", scene: "started", view: "rider", stops: [
      { at: ["div.gap-2", "I have everything"], title: "Eyes on the road", body: "Each stop is one big button. When you press it, the next instruction is read aloud, so you can put the phone away." },
    ] },
    { id: "door", name: "At the door", path: "/app/rider", chapter: "door", scene: "collected", view: "rider", stops: [
      { at: ["section", "Stop 6 of 6"], title: "Last stop", body: "Everything is collected and the first door is done. Priya's order is all that is left in the bag." },
      { at: "[data-dialog]", title: "Sign it on your own device", body: "It signs the time and the place, and the photo if you take one. If any of that is changed later, the check fails.", run: [{ click: ["button", "Deliver and sign"] }] },
    ] },
    { id: "proof", name: "Delivery proof", path: "/app/proofs/…", chapter: "record", scene: "delivered", view: "proof", stops: [
      { at: ["section", "What was checked"], title: "Your answer, if anyone asks", body: "If a customer says the bag never came, this shows your device was 7 m from the door when it was signed." },
    ] },
    { id: "month", name: "History", path: "/app/rider", chapter: "record", scene: "delivered", view: "rider", stops: [
      { at: [".grid-cols-2", "Trips, 30 days"], place: "bottom", title: "Your month so far", body: "8 trips and 12 deliveries, and every delivery has a proof that checks out.", run: [{ click: ["[role=tab]", "History"] }] },
    ] },
  ],
};
