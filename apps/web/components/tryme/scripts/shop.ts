import type { Script } from "../script";

/* Every figure quoted here comes from recording/shop.json. The end-to-end test checks that it is also on the screen. */
export const shop: Script = {
  id: "shop", href: "/tryme/shop", person: "Ramesh Sharma", place: "Sharma General", role: "Shopkeeper", cta: "Open the shop",
  pitch: "Run the counter for one evening. Three orders arrive within a minute, and no shop on the street can fill them alone.",
  does: ["Bill a customer by voice", "Pack for a neighbour's order", "See why a rider got a trip", "Settle up with one payment per shop"],
  intro: { title: "Mind the shop for an evening", body: "You run Sharma General, one of four shops in a Malleshwaram lane. You will bill a customer, get through a rush and settle with your neighbours." },
  outro: { title: "Shutters down", body: "Three orders went out on two trips, each with a signed proof, and one payment per neighbour closed the day.", as: "shopkeeper", join: "Set up my shop" },
  chapters: [{ id: "counter", label: "Your counter" }, { id: "rush", label: "The rush" }, { id: "money", label: "The money" }, { id: "street", label: "Your street" }],
  screens: [
    { id: "overview", name: "Overview", path: "/app/overview", chapter: "counter", scene: "open", view: "overview", stops: [
      { at: [".grid-cols-2", "Open orders"], place: "bottom", title: "Your week at a glance", body: "30 orders delivered in seven days, 90% of them on time. For 16 of them, no single shop had everything the customer wanted." },
      { at: ["a", "Trips saved by planning"], title: "12 rides nobody had to make", body: "Those 30 orders went out on 18 trips, because neighbours' orders were put in one bag." },
      { at: ["section", "The lane now"], title: "The street, right now", body: "Four shops a short walk apart, and two riders on duty. Your shop is the hub, where they wait between trips." },
    ] },
    { id: "inventory", name: "Inventory", path: "/app/inventory", chapter: "counter", scene: "open", view: "inventory", stops: [
      { at: ["header", "Only you can see this"], place: "bottom", title: "Nobody else can open this page", body: "Your neighbours are also your competition. They are told what you can offer for one order, and never what is on your shelf." },
      { at: ["tr", "Maggi 4-pack"], title: "One line for each thing you sell", body: "Your price, what is held for orders, and what is on the shelf. Counter sales and lane orders bring the count down for you." },
    ] },
    { id: "billing", name: "Counter sale", path: "/app/billing", chapter: "counter", scene: "open", view: "billing", stops: [
      { at: ["form", "Add to the bill"], title: "Say what you sold", body: "Hindi, Kannada, English or a mix, the way you would call it out. You can speak it or type it.", run: [{ type: "textarea", text: "do Maggi 4-pack, ek kilo cheeni aur teen Parle-G" }] },
      { at: ["section", "This bill"], title: "Cheeni became sugar", body: "Three lines at your own prices, ₹188 in all. Check it, then press the yellow button and the stock count drops.", run: [{ click: ["button", "Add to the bill"] }] },
    ] },
    { id: "packing", name: "My shop", path: "/app/shop", chapter: "rush", scene: "planned", view: "shop", stops: [
      { at: [".grid-cols-2", "Pick lists to pack"], place: "bottom", title: "Here comes the rush", body: "Three orders reached the lane in under a minute. Two came to your shop, and you have one list to pack." },
      { at: ["section", "For Suresh Kumar"], title: "Pack two things, not the whole order", body: "The lane needs one Maggi 4-pack and one Parle-G from your shelf. Suresh picks up the rest from your neighbours." },
      { at: ["li.px-5", "asked for"], title: "The lane asks, and only about what it needs", body: "It wanted one Maggi 4-pack, so you offered one. Nobody learns how many more are on your shelf.", run: [{ click: ["[role=tab]", "What the lane asked you"] }] },
    ] },
    { id: "dispatch", name: "Dispatch", path: "/app/dispatch", chapter: "rush", scene: "planned", view: "dispatch", stops: [
      { at: "[role=img]", title: "Three orders, two riders", body: "The lane plans them together. Suresh takes two orders in one loop, and Imran takes the third." },
      { at: ["section", "Suresh Kumar"], title: "Six stops, each with a time", body: "Four shops, then two doors. KQ-169 was placed with Lakshmi Provisions, so you see its number and not the customer's name." },
    ] },
    { id: "plan", name: "The plan", path: "/app/dispatch/…", chapter: "rush", scene: "planned", view: "plan", stops: [
      { at: ["section", "How it compared"], title: "Why this plan and not another", body: "Grabbing the best-looking trip first would send one rider for all three and make one customer wait too long. This plan has nobody late, and a full search proved it is the best one." },
    ] },
    { id: "munshi", name: "Munshi AI", path: "/app/munshi", chapter: "rush", scene: "planned", view: "munshi", stops: [
      { at: ["div", "This plan saved"], title: "Or just ask", body: "Munshi looks things up with the same permissions you have. It cannot change stock, trips or money unless you agree first.", run: [{ click: ["button", "Why did the last rider"] }] },
    ] },
    { id: "ledger", name: "Financial ledger", path: "/app/ledger", chapter: "money", scene: "owed", view: "ledger", stops: [
      { at: [".grid", "You owe Lakshmi"], place: "bottom", title: "Who owes whom", body: "Your neighbours filled the gaps in your orders, so tonight you owe three of them. What Lakshmi Provisions owed you is already taken off." },
      { at: "[data-dialog]", title: "Read it, then sign it", body: "Both shops sign every entry, each on their own device. After that, neither can quietly change the amount.", run: [{ click: ["button", "Sign 6"] }] },
      { at: ["[role=status]", "check out"], place: "bottom", title: "135 entries, one chain", body: "Each entry carries the fingerprint of the one before it. If anyone changed a digit, this check would point to it.", run: [{ click: ["button", "Keep it"] }, { click: ["button", "Check the whole chain"] }] },
    ] },
    { id: "netting", name: "Settlements", path: "/app/settlements", chapter: "money", scene: "netted", view: "settlements", stops: [
      { at: ["li", "Lakshmi Provisions"], title: "One payment, not three", body: "Goods worth ₹94 moved between you and Lakshmi Provisions today, in both directions. It comes down to one transfer of ₹74." },
      { at: "[data-dialog]", title: "Pay from your own UPI app", body: "The money goes from your account to theirs. KiranaQ prepares the code and never holds a rupee.", run: [{ click: ["li", "Lakshmi Provisions", "button"] }] },
    ] },
    { id: "settled", name: "Settlements", path: "/app/settlements", chapter: "money", scene: "settled", view: "settlements", stops: [
      { at: ["li", "Lakshmi Provisions"], title: "Settled when they say so", body: "Opening a payment link proves nothing. This turned to settled only after Lakshmi Provisions confirmed that the money had arrived." },
    ] },
    { id: "lane", name: "Lane network", path: "/app/lane", chapter: "street", scene: "open", view: "lane", stops: [
      { at: "[data-dialog]", title: "Bring in the next shop", body: "Show this code to a neighbour, or make one for a rider or your regulars. It works once, and stops after two days.", run: [{ click: ["button", "Invite someone"] }, { click: ["button", "Create the invitation"] }] },
    ] },
  ],
};
