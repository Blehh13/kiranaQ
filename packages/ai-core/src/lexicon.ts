import type { Unit } from "@kiranaq/shared";

/** Numbers as people say them in Hindi, Kannada and English, in Latin, Devanagari and Kannada script. */
const groups: [number, string][] = [
  [0.25, "paav pav pao quarter कल पाव kaalu ಕಾಲು"], [0.5, "aadha adha aadhi adhi half ardha ardh आधा आधी ಅರ್ಧ"], [0.75, "pauna paun पौन पौना mukkalu ಮುಕ್ಕಾಲು"],
  [1, "ek one एक ondu ondhu ಒಂದು"], [1.5, "dedh derh डेढ़ डेढ onduvare ಒಂದೂವರೆ"], [2, "do two दो eradu yeradu ಎರಡು"], [2.5, "dhai dhaai ढाई eraduvare ಎರಡೂವರೆ"],
  [3, "teen three तीन mooru muru ಮೂರು"], [4, "char chaar four चार naalku nalku ಅ ನಾಲ್ಕು"], [5, "paanch panch five पांच पाँच aidu ಐದು"], [6, "chhe cheh chhah six छह छः छे aaru ಆರು"], [7, "saat seven सात elu yelu ಏಳು"],
  [8, "aath aat eight आठ entu ಎಂಟು"], [9, "nau nine नौ ombattu ಒಂಬತ್ತು"], [10, "das dus ten दस hattu ಹತ್ತು"], [11, "gyarah eleven ग्यारह hannondu ಹನ್ನೊಂದು"], [12, "barah baarah twelve dozen darjan बारह दर्जन hanneradu ಹನ್ನೆರಡು ಡಜನ್"], [15, "pandrah fifteen पंद्रह"], [20, "bees twenty बीस ippattu ಇಪ್ಪತ್ತು"], [24, "chaubis चौबीस"], [30, "tees thirty तीस"], [50, "pachas fifty पचास"],
];
export const NUMBERS = new Map<string, number>(groups.flatMap(([n, w]) => w.split(" ").filter((x) => x !== "कल" && x !== "ಅ").map((x) => [x, n] as const)));

export interface UnitWord { unit: Unit | "count"; factor: number }
const units: [UnitWord, string][] = [
  [{ unit: "kg", factor: 1 }, "kg kgs kilo kilos kilogram kilograms kilogramme किलो कि.ग्रा केजी ಕೆಜಿ ಕಿಲೋ ಕೇಜಿ"], [{ unit: "kg", factor: 0.001 }, "g gm gms gram grams grms ग्राम ಗ್ರಾಂ"],
  [{ unit: "litre", factor: 1 }, "l ltr ltrs litre litres liter liters लीटर ಲೀಟರ್"], [{ unit: "litre", factor: 0.001 }, "ml mls एमएल ಎಂಎಲ್"],
  [{ unit: "count", factor: 1 }, "packet packets pkt pkts pack packs paket पैकेट पैक पैकेट्स ಪ್ಯಾಕೆಟ್ ಪ್ಯಾಕ್ bottle bottles botal बोतल ಬಾಟಲ್ ಬಾಟಲಿ piece pieces pcs pc nos unit units peice पीस नग ಪೀಸ್ loaf loaves bar bars box boxes dabba डिब्बा tin can cans pouch pouches bunch katta"],
];
export const UNIT_WORDS = new Map<string, UnitWord>(units.flatMap(([u, w]) => w.split(" ").map((x) => [x, u] as const)));

export const FILLERS = new Set(
  ("bhaiya bhaiyya bhai bhaia didi uncle aunty anna akka sir madam ji please pls plz kindly hi hello namaste namaskara namaskar bhej bhejo bhejna bhejdo bhijwa dena dedo dijiye de dijiyega dij chahiye chaiye chahie mujhe hume humko muje mereko ko ka ki ke hai hain na ho kar karo krdo kardo send me us want need get give bring deliver some the a an of and i we would like to for my home ghar pe par order today aaj abhi jaldi quick now urgent asap " +
    "beku bekithu kodi kodri kalisi kalsi kalisri nanage namage mattu haaku kalsikodi dayavittu " +
    "भैया भाई दीदी अंकल जी कृपया भेज भेजो देना दो_ दे दीजिए चाहिए मुझे हमें को का की के है हैं ना कर करो और घर पर आज अभी जल्दी " +
    "ಅಣ್ಣ ಅಕ್ಕ ಸರ್ ದಯವಿಟ್ಟು ಬೇಕು ಕೊಡಿ ಕಳಿಸಿ ಕಳುಹಿಸಿ ನನಗೆ ನಮಗೆ ಮತ್ತು ಹಾಕಿ ಮನೆಗೆ ಇವತ್ತು ಬೇಗ").split(" "),
);
/** Words that separate one item from the next. */
export const CONJUNCTIONS = new Set("and aur or plus also with mattu saath phir fir और तथा फिर ಮತ್ತು ಜೊತೆಗೆ & +".split(" "));

export const HINDI_WORDS = new Set("bhaiya bhai aur bhej bhejo ek teen char paanch aadha adha kilo chahiye dena dedo mujhe dedh dhai paav didi ji abhi jaldi kya kyun kitna kaun".split(" "));
export const KANNADA_WORDS = new Set("beku ondu eradu mooru naalku aidu ardha kodi kalisi kalsi mattu anna akka nanage yaake yake eshtu yaaru".split(" "));
