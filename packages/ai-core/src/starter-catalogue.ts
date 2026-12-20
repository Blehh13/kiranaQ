import type { Unit } from "@kiranaq/shared";

/**
 * Starter catalogue for new lanes and the demo. Prices are sample prices in paise, not quotes.
 * Barcodes use the 29 prefix, which GS1 reserves for in-store use, so none can be mistaken for a real product's EAN.
 */
export interface StarterProduct { sku: string; name: string; brand?: string; size?: string; unit: Unit; category: string; pricePaise: number; aliases: { en?: string; hi?: string; kn?: string }; barcode?: string }

const P = (sku: string, name: string, unit: Unit, category: string, rupees: number, o: { brand?: string; size?: string; en?: string; hi?: string; kn?: string } = {}): StarterProduct =>
  ({ sku, name, unit, category, pricePaise: Math.round(rupees * 100), brand: o.brand, size: o.size, aliases: { en: o.en, hi: o.hi, kn: o.kn } });

const ean = (n: number) => { const b = `29${String(n).padStart(10, "0")}`; const s = [...b].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0); return b + ((10 - (s % 10)) % 10); };

export const CATEGORIES = [["dairy", "Dairy & eggs"], ["produce", "Fruit & vegetables"], ["staples", "Staples"], ["snacks", "Snacks & noodles"], ["drinks", "Drinks"], ["bakery", "Bakery"], ["home", "Home & laundry"], ["care", "Personal care"]] as const;

/** Aliases are separated by "|". */
export const STARTER_CATALOGUE: StarterProduct[] = [
  P("amul_taaza_500ml", "Amul Taaza", "packet", "dairy", 28, { brand: "Amul", size: "500 ml", en: "milk|amul milk|taaza milk|milk packet|toned milk", hi: "doodh|dudh|amul doodh|दूध|अमूल ताज़ा|अमूल ताजा|अमूल दूध|ताज़ा दूध", kn: "haalu|halu|hallu|ಹಾಲು|ಅಮುಲ್ ತಾಜಾ|ಅಮುಲ್ ಹಾಲು" }),
  P("nandini_curd_500g", "Nandini Curd", "packet", "dairy", 26, { brand: "Nandini", size: "500 g", en: "curd|yogurt|yoghurt", hi: "dahi|दही", kn: "mosaru|ಮೊಸರು|ನಂದಿನಿ ಮೊಸರು" }),
  P("amul_butter_100g", "Amul Butter", "pack", "dairy", 60, { brand: "Amul", size: "100 g", en: "butter", hi: "makhan|मक्खन|अमूल बटर|बटर", kn: "benne|ಬೆಣ್ಣೆ|ಅಮುಲ್ ಬೆಣ್ಣೆ" }),
  P("amul_cheese_200g", "Amul Cheese Slices", "pack", "dairy", 140, { brand: "Amul", size: "200 g", en: "cheese|cheese slices", hi: "चीज़|चीज", kn: "ಚೀಸ್" }),
  P("paneer_200g", "Milky Mist Paneer", "pack", "dairy", 95, { brand: "Milky Mist", size: "200 g", en: "paneer|cottage cheese", hi: "पनीर", kn: "ಪನೀರ್" }),
  P("eggs_loose", "Eggs", "unit", "dairy", 7, { en: "egg|eggs", hi: "anda|ande|aanda|अंडा|अंडे", kn: "motte|mottegalu|ಮೊಟ್ಟೆ|ಮೊಟ್ಟೆಗಳು" }),
  P("tomato_loose", "Tomato", "kg", "produce", 40, { en: "tomatoes", hi: "tamatar|tamaatar|tamater|टमाटर", kn: "ಟೊಮೇಟೊ|ಟೊಮ್ಯಾಟೊ|ಟೊಮೆಟೊ" }),
  P("onion_loose", "Onion", "kg", "produce", 35, { en: "onions", hi: "pyaaz|pyaz|kanda|प्याज|प्याज़", kn: "eerulli|irulli|ಈರುಳ್ಳಿ" }),
  P("potato_loose", "Potato", "kg", "produce", 30, { en: "potatoes", hi: "aloo|aalu|alu|आलू", kn: "aalugadde|alugadde|ಆಲೂಗಡ್ಡೆ" }),
  P("banana_loose", "Banana", "kg", "produce", 50, { en: "bananas", hi: "kela|kele|केला|केले", kn: "baalehannu|balehannu|ಬಾಳೆಹಣ್ಣು" }),
  P("apple_loose", "Apple", "kg", "produce", 180, { en: "apples", hi: "seb|सेब", kn: "sebu|ಸೇಬು" }),
  P("chilli_loose", "Green Chilli", "kg", "produce", 80, { en: "chilli|chillies|green chillies", hi: "hari mirch|mirchi|mirch|हरी मिर्च|मिर्च", kn: "hasimenasinakai|menasinakai|ಹಸಿಮೆಣಸಿನಕಾಯಿ|ಮೆಣಸಿನಕಾಯಿ" }),
  P("coriander_bunch", "Coriander Bunch", "unit", "produce", 10, { en: "coriander|coriander leaves", hi: "dhaniya|dhania|hara dhaniya|धनिया", kn: "kothambari|kottambari soppu|ಕೊತ್ತಂಬರಿ" }),
  P("lemon_loose", "Lemon", "unit", "produce", 5, { en: "lemons|lime", hi: "nimbu|neebu|नींबू", kn: "nimbe|nimbehannu|ನಿಂಬೆ|ನಿಂಬೆಹಣ್ಣು" }),
  P("ginger_loose", "Ginger", "kg", "produce", 120, { hi: "adrak|अदरक", kn: "shunti|ಶುಂಠಿ" }),
  P("rice_sona_loose", "Sona Masoori Rice", "kg", "staples", 62, { en: "rice|sona masoori", hi: "chawal|chaawal|चावल", kn: "akki|ಅಕ್ಕಿ" }),
  P("atta_5kg", "Aashirvaad Atta", "pack", "staples", 285, { brand: "Aashirvaad", size: "5 kg", en: "atta|wheat flour|ashirvad atta", hi: "aata|gehu ka atta|आटा|आशीर्वाद आटा", kn: "godhi hittu|ಗೋಧಿ ಹಿಟ್ಟು" }),
  P("toor_dal_loose", "Toor Dal", "kg", "staples", 165, { en: "dal|arhar dal", hi: "daal|arhar|दाल|तूर दाल|अरहर दाल", kn: "togari bele|bele|ತೊಗರಿ ಬೇಳೆ|ಬೇಳೆ" }),
  P("sugar_loose", "Sugar", "kg", "staples", 46, { hi: "cheeni|chini|shakkar|चीनी|शक्कर", kn: "sakkare|ಸಕ್ಕರೆ" }),
  P("salt_1kg", "Tata Salt", "packet", "staples", 28, { brand: "Tata", size: "1 kg", en: "salt", hi: "namak|नमक|टाटा नमक", kn: "uppu|ಉಪ್ಪು" }),
  P("sunflower_oil_1l", "Gold Winner Sunflower Oil", "packet", "staples", 145, { brand: "Gold Winner", size: "1 L", en: "oil|sunflower oil|cooking oil", hi: "tel|तेल", kn: "enne|ಎಣ್ಣೆ" }),
  P("poha_500g", "Poha", "packet", "staples", 38, { size: "500 g", en: "beaten rice|flattened rice", hi: "पोहा|chivda", kn: "avalakki|ಅವಲಕ್ಕಿ" }),
  P("tea_250g", "Red Label Tea", "pack", "drinks", 140, { brand: "Brooke Bond", size: "250 g", en: "tea|tea powder|red label", hi: "chai|chai patti|chaipatti|चाय|चाय पत्ती", kn: "chaha pudi|tea pudi|ಚಹಾ|ಟೀ ಪುಡಿ" }),
  P("coffee_200g", "Cothas Coffee", "pack", "drinks", 130, { brand: "Cothas", size: "200 g", en: "coffee|coffee powder|filter coffee", hi: "कॉफ़ी|कॉफी", kn: "kaapi|kaapi pudi|ಕಾಫಿ|ಕಾಫಿ ಪುಡಿ" }),
  P("coke_750ml", "Coca-Cola", "bottle", "drinks", 40, { brand: "Coca-Cola", size: "750 ml", en: "coke|coca cola|cola", hi: "कोक|कोका कोला", kn: "ಕೋಕ್|ಕೋಕಾ ಕೋಲಾ" }),
  P("water_1l", "Bisleri Water", "bottle", "drinks", 20, { brand: "Bisleri", size: "1 L", en: "water|bisleri|water bottle", hi: "paani|pani|पानी", kn: "neeru|ನೀರು" }),
  P("maggi_4pk", "Maggi 4-pack", "pack", "snacks", 56, { brand: "Maggi", size: "280 g", en: "maggi|maggi noodles|noodles|maggi 4 pack|maggie", hi: "मैगी|मैगी नूडल्स", kn: "ಮ್ಯಾಗಿ|ಮ್ಯಾಗಿ ನೂಡಲ್ಸ್" }),
  P("parle_g", "Parle-G", "packet", "snacks", 10, { brand: "Parle", size: "80 g", en: "parle g|parleg|parle|glucose biscuit|biscuit|biscuits", hi: "पारले जी|पारले-जी|बिस्कुट", kn: "ಪಾರ್ಲೆ ಜಿ|ಪಾರ್ಲೆ-ಜಿ|ಬಿಸ್ಕೆಟ್" }),
  P("good_day_200g", "Good Day Cashew", "packet", "snacks", 35, { brand: "Britannia", size: "200 g", en: "good day|goodday|cashew biscuit", hi: "गुड डे", kn: "ಗುಡ್ ಡೇ" }),
  P("lays_magic_masala", "Lay's Magic Masala", "packet", "snacks", 20, { brand: "Lay's", size: "48 g", en: "lays|chips|magic masala|lays chips", hi: "चिप्स|लेज़", kn: "ಚಿಪ್ಸ್|ಲೇಸ್" }),
  P("haldiram_bhujia", "Haldiram's Aloo Bhujia", "packet", "snacks", 55, { brand: "Haldiram's", size: "200 g", en: "bhujia|aloo bhujia|haldiram", hi: "sev|भुजिया|आलू भुजिया", kn: "ಭುಜಿಯಾ" }),
  P("bread_400g", "Modern Bread", "packet", "bakery", 45, { brand: "Modern", size: "400 g", en: "bread|bread loaf|white bread", hi: "double roti|ब्रेड|डबल रोटी", kn: "ಬ್ರೆಡ್" }),
  P("pav_6", "Pav 6-pack", "pack", "bakery", 30, { en: "pav bun|buns|ladi pav|pav bread", hi: "पाव बन|लादी पाव", kn: "ಪಾವ್|ಬನ್" }),
  P("rusk_200g", "Britannia Rusk", "packet", "bakery", 40, { brand: "Britannia", size: "200 g", en: "rusk|toast", hi: "रस्क|टोस्ट", kn: "ರಸ್ಕ್" }),
  P("surf_1kg", "Surf Excel", "packet", "home", 145, { brand: "Surf Excel", size: "1 kg", en: "surf|surf excel 1 kg|washing powder|detergent", hi: "सर्फ|सर्फ एक्सेल|कपड़े धोने का पाउडर", kn: "ಸರ್ಫ್|ಸರ್ಫ್ ಎಕ್ಸೆಲ್" }),
  P("vim_bar", "Vim Bar", "unit", "home", 20, { brand: "Vim", size: "200 g", en: "vim|dishwash bar", hi: "विम|विम बार|bartan sabun", kn: "ವಿಮ್" }),
  P("harpic_500ml", "Harpic", "bottle", "home", 105, { brand: "Harpic", size: "500 ml", en: "toilet cleaner", hi: "हार्पिक", kn: "ಹಾರ್ಪಿಕ್" }),
  P("matchbox", "Matchbox", "unit", "home", 2, { en: "matches|match box", hi: "machis|maachis|माचिस", kn: "bendi|benki pottana|ಬೆಂಕಿಪೊಟ್ಟಣ" }),
  P("dettol_soap", "Dettol Soap", "unit", "care", 42, { brand: "Dettol", size: "125 g", en: "soap|dettol|bathing soap", hi: "sabun|saabun|साबुन", kn: "sabunu|ಸೋಪು|ಸಾಬೂನು" }),
  P("colgate_100g", "Colgate Toothpaste", "unit", "care", 68, { brand: "Colgate", size: "100 g", en: "colgate|toothpaste|tooth paste", hi: "कोलगेट|टूथपेस्ट|manjan", kn: "ಕೋಲ್ಗೇಟ್|ಟೂತ್‌ಪೇಸ್ಟ್" }),
].map((p, i) => (p.unit === "kg" ? p : { ...p, barcode: ean(1001 + i) }));

export const starterEntries = () => STARTER_CATALOGUE.map((p) => ({ productId: p.sku, sku: p.sku, name: p.name, brand: p.brand, size: p.size, unit: p.unit, aliases: Object.values(p.aliases).flatMap((a) => a?.split("|") ?? []) }));
