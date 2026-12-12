/**
 * Guest-facing words in English and Hindi. Staff and owner screens stay in English.
 * Menu names come from the owner (nameHi); anything without a Hindi name shows in English.
 */
import type { MenuCategory, MenuItem, MenuLang } from "./types";

const STRINGS = {
  menu: { en: "Menu", hi: "मेन्यू" },
  bag: { en: "Bag", hi: "थैला" },
  all: { en: "All", hi: "सभी" },
  veg: { en: "Veg", hi: "शाकाहारी" },
  nonVeg: { en: "Non-veg", hi: "मांसाहारी" },
  vegan: { en: "Vegan", hi: "वीगन" },
  search: { en: "Search the menu", hi: "मेन्यू में खोजें" },
  nothingHere: { en: "Nothing here", hi: "यहाँ कुछ नहीं मिला" },
  nothingHereBody: { en: "Try another section or clear the search.", hi: "दूसरा सेक्शन चुनें या खोज साफ़ करें।" },
  add: { en: "Add", hi: "जोड़ें" },
  soldOut: { en: "Sold out", hi: "ख़त्म" },
  callWaiter: { en: "Call waiter", hi: "वेटर बुलाएँ" },
  askBill: { en: "Ask for bill", hi: "बिल मँगाएँ" },
  waiterComing: { en: "A waiter is on the way", hi: "वेटर आ रहे हैं" },
  billComing: { en: "Your bill is on the way", hi: "आपका बिल आ रहा है" },
  alreadyAsked: { en: "Already asked, staff have it", hi: "पहले ही बता दिया है" },
  orderingPaused: { en: "Ordering is paused. Please ask the staff.", hi: "अभी ऑर्डर बंद है। कृपया स्टाफ़ से पूछें।" },
  stale: { en: "Connection is weak. Your order may not reach the kitchen.", hi: "इंटरनेट कमज़ोर है। ऑर्डर रसोई तक न पहुँचे, ऐसा हो सकता है।" },
  favourites: { en: "House favourites", hi: "सबसे पसंदीदा" },
  contents: { en: "Inside this menu", hi: "इस मेन्यू में" },
  openMenu: { en: "Open the menu", hi: "मेन्यू खोलें" },
  swipeHint: { en: "Swipe to turn the page", hi: "पन्ना पलटने के लिए स्वाइप करें" },
  dishes: { en: "dishes", hi: "आइटम" },
  vegOnly: { en: "Veg only", hi: "सिर्फ़ शाकाहारी" },
  cover: { en: "Welcome", hi: "स्वागत" },
  viewOrder: { en: "View order", hi: "ऑर्डर देखें" },
  placeOrder: { en: "Place order", hi: "ऑर्डर करें" },
  orderingClosed: { en: "Ordering closed", hi: "ऑर्डर बंद" },
  items: { en: "items", hi: "आइटम" },
  options: { en: "Choose options", hi: "विकल्प चुनें" },
  bestseller: { en: "Bestseller", hi: "बेस्टसेलर" },
  popular: { en: "Popular", hi: "लोकप्रिय" },
  soldOutToday: { en: "Sold out today", hi: "आज ख़त्म" },
  noResults: { en: "No dishes match", hi: "कोई आइटम नहीं मिला" },
  closeSearch: { en: "Close search", hi: "खोज बंद करें" },
  page: { en: "Page", hi: "पन्ना" },
  payAtCounter: { en: "Pay at the counter or by UPI", hi: "काउंटर पर या UPI से भुगतान करें" },
  payCash: { en: "Pay at the counter", hi: "काउंटर पर भुगतान करें" },
  table: { en: "Table", hi: "टेबल" },
  payAtEnd: { en: "Pay once when you're done", hi: "जाते समय एक बार भुगतान करें" },
  onTableBill: {
    en: "Added to your table's bill. Keep ordering, and pay once at the end.",
    hi: "आपकी टेबल के बिल में जुड़ गया। और ऑर्डर करते रहें, भुगतान अंत में एक बार।",
  },
  tableBill: { en: "Table bill", hi: "टेबल का बिल" },
  seeTableBill: { en: "See table bill", hi: "टेबल का बिल देखें" },
  orderMore: { en: "Order more", hi: "और ऑर्डर करें" },
  shareBill: { en: "Share bill with the table", hi: "बिल टेबल के साथ शेयर करें" },
  billPaid: { en: "Paid. Thank you for visiting!", hi: "भुगतान हो गया। आने के लिए धन्यवाद!" },
  billOpen: { en: "Open bill. Pay at the end of your visit.", hi: "बिल खुला है। जाते समय भुगतान करें।" },
  waitingAccept: { en: "Sent. Waiting for the cafe to accept it.", hi: "भेज दिया। कैफ़े के स्वीकार करने का इंतज़ार है।" },
  accepted: { en: "The cafe has your order.", hi: "कैफ़े को आपका ऑर्डर मिल गया है।" },
  orderAgain: { en: "Order again", hi: "फिर से ऑर्डर करें" },
  fssai: { en: "FSSAI licence", hi: "FSSAI लाइसेंस" },
  stampsLead: { en: "Stamp card: every", hi: "स्टैम्प कार्ड: हर" },
  stampsTail: {
    en: "paid orders, the next one has a free item. Add your mobile number at checkout.",
    hi: "भुगतान वाले ऑर्डर के बाद अगले ऑर्डर में एक आइटम मुफ़्त। चेकआउट पर मोबाइल नंबर डालें।",
  },
  happyNow: { en: "Happy hour now:", hi: "हैप्पी आवर अभी:" },
  happyOff: { en: "off", hi: "छूट" },
  happyOn: { en: "on", hi: "पर" },
  happyAll: { en: "the whole menu", hi: "पूरे मेन्यू" },
  happyUntil: { en: "until", hi: "तक" },
  comboIncludes: { en: "Includes", hi: "इसमें शामिल" },
  comboSave: { en: "save", hi: "बचत" },
} as const;

export type StringKey = keyof typeof STRINGS;

export function t(lang: MenuLang, key: StringKey): string {
  return STRINGS[key][lang] || STRINGS[key].en;
}

export function itemName(item: Pick<MenuItem, "name" | "nameHi">, lang: MenuLang): string {
  return (lang === "hi" && item.nameHi?.trim()) || item.name;
}

export function itemDescription(item: Pick<MenuItem, "description" | "descriptionHi">, lang: MenuLang): string {
  return (lang === "hi" && item.descriptionHi?.trim()) || item.description || "";
}

export function categoryName(cat: Pick<MenuCategory, "name" | "nameHi"> | undefined, lang: MenuLang): string {
  if (!cat) return "";
  return (lang === "hi" && cat.nameHi?.trim()) || cat.name;
}

/** Veg means veg or vegan tag; anything tagged nonveg is non-veg; else unknown (no dot). */
export function vegKind(item: Pick<MenuItem, "tags">): "veg" | "nonveg" | null {
  const tags = (item.tags || []) as string[];
  if (tags.includes("nonveg")) return "nonveg";
  if (tags.includes("veg") || tags.includes("vegan")) return "veg";
  return null;
}

/** Search matches English and Hindi names, descriptions and tags. */
export function matchesSearch(item: MenuItem, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const hay = [item.name, item.description, item.nameHi, item.descriptionHi, ...(item.tags || [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(s);
}
