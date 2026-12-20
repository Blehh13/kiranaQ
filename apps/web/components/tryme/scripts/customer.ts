import type { Script } from "../script";

export const customer: Script = {
  id: "customer", href: "/tryme/customer", person: "Priya Nair", place: "11th Cross", role: "Customer", cta: "Order dinner",
  pitch: "Ask for milk, noodles and tomatoes in one breath. Three shops fill the bag, one rider brings it, and you can check the proof yourself.",
  does: ["Order in your own words", "Watch one bag fill at three shops", "Pay your own shop by UPI", "Check a signature in your browser"],
  intro: { title: "Order dinner in one sentence", body: "You live on 11th Cross and you need milk, noodles and tomatoes. No shop on the street has all three, and that turns out not to matter." },
  outro: { title: "Dinner is sorted", body: "One sentence, one bag and one shop to pay, with a delivery proof you checked yourself.", as: "customer", join: "Order from my street" },
  chapters: [{ id: "order", label: "Order" }, { id: "delivery", label: "Delivery" }, { id: "proof", label: "Proof" }],
  screens: [
    { id: "store", name: "Order", path: "/app/store", chapter: "order", scene: "store", view: "store", stops: [
      { at: ["form", "Read my order"], title: "Order the way you talk", body: "Speak it, type it or paste a message. There is no list to scroll unless you want one.", run: [{ type: "textarea", text: "Bhaiya do Amul Taaza, ek Maggi 4-pack aur aadha kilo tamatar bhej do" }] },
      { at: ["div.border-t", "Read as"], title: "Check what it understood", body: "Tamatar became tomato, and aadha kilo became 500 g. When a line is unclear it asks you and does not guess.", run: [{ click: ["button", "Read my order"] }] },
      { at: "[data-dialog]", title: "One basket, one shop to pay", body: "It comes to ₹132. Nothing is ordered until you press the button at the end.", run: [{ click: ["button", "Add 3 items"] }] },
    ] },
    { id: "planned", name: "Your order", path: "/app/orders/…", chapter: "order", scene: "planned", view: "order", stops: [
      { at: ["section", "Planned arrival"], title: "An arrival time that was planned", body: "Suresh Kumar is bringing it. The time comes from the route itself, shop by shop, up to your door." },
      { at: ["section", "from Lakshmi Provisions"], title: "Three shops, one bag", body: "Noodles from Sharma General, milk from Lakshmi Provisions and tomatoes from Ganesh Fruits. You never had to ask who has what." },
      { at: ["section", "What happened"], title: "Why it is no longer Imran", body: "Imran Khan had this order first. Then a neighbour ordered too, the lane planned again, and one rider could carry both." },
    ] },
    { id: "coming", name: "On the way", path: "/app/orders/…", chapter: "delivery", scene: "coming", view: "order", stops: [
      { at: "[role=img]", title: "Follow it down the street", body: "The yellow line runs past each shop to your door. You see where the rider is only while your order is on its way." },
    ] },
    { id: "delivered", name: "Delivered", path: "/app/orders/…", chapter: "delivery", scene: "delivered", view: "order", stops: [
      { at: ["section", "Signed delivery proof"], title: "Signed for at your door", body: "If something is missing, say so here. Your shop sees your message next to the proof and answers you." },
      { at: "[data-dialog]", title: "Pay your shop, not an app", body: "₹132 goes straight to Sharma General by UPI. Cash at the door works too.", run: [{ click: ["button", "by UPI"] }] },
    ] },
    { id: "proof", name: "Delivery proof", path: "/app/proofs/…", chapter: "proof", scene: "delivered", view: "proof", stops: [
      { at: ["section", "What was checked"], title: "What the proof says", body: "Signed by the rider's registered device, 7 m from your door, and unchanged since. No photo was taken this time, and it tells you that as well." },
      { at: ["div.border-t", "You do not have to take"], title: "Do not take our word for it", body: "This one is real, even in a tour. Your browser just worked through the signature by itself, without asking our server.", run: [{ click: ["button", "Check in my browser"] }] },
      { at: ["section", "Anyone can scan"], title: "Anyone can check it", body: "The code opens a public page for this delivery. Let us look at what a stranger would see there." },
    ] },
    { id: "public", name: "Public check", path: "/verify/…", chapter: "proof", scene: "delivered", view: "verify", bare: true, stops: [
      { at: ["section", "Signature"], title: "The same checks, and nothing about you", body: "No name, no address and no position. It also says plainly that this delivery was simulated, because this is a sample." },
    ] },
  ],
};
