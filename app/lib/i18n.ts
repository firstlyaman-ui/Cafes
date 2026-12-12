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
  // Bag, checkout, order and bill pages.
  edit: { en: "Edit", hi: "बदलें" },
  remove: { en: "Remove", hi: "हटाएँ" },
  each: { en: "each", hi: "प्रति" },
  subtotal: { en: "Subtotal", hi: "कुल (टैक्स से पहले)" },
  total: { en: "Total", hi: "कुल" },
  readyIn: { en: "Ready in about", hi: "तैयार होने में लगभग" },
  back: { en: "Back", hi: "वापस" },
  backToMenu: { en: "Back to the menu", hi: "मेन्यू पर वापस" },
  yourOrder: { en: "Your order", hi: "आपका ऑर्डर" },
  addMore: { en: "Add more", hi: "और जोड़ें" },
  dineIn: { en: "Dine in", hi: "यहीं खाएँगे" },
  takeaway: { en: "Takeaway", hi: "पैक करवाएँ" },
  yourDetails: { en: "Your details (optional)", hi: "आपकी जानकारी (ज़रूरी नहीं)" },
  name: { en: "Name", hi: "नाम" },
  namePh: { en: "So staff can call you", hi: "ताकि स्टाफ़ आपको बुला सके" },
  mobile: { en: "Mobile", hi: "मोबाइल" },
  mobilePh: { en: "For stamps and order updates", hi: "स्टैम्प और ऑर्डर अपडेट के लिए" },
  mobileNote: { en: "Used only for this cafe. Never shared.", hi: "सिर्फ़ इस कैफ़े के लिए। किसी से शेयर नहीं होगा।" },
  whatsappOffers: { en: "Send me offers on WhatsApp. I can stop anytime.", hi: "WhatsApp पर ऑफ़र भेजें। कभी भी बंद कर सकते हैं।" },
  kitchenNote: { en: "Note for the kitchen", hi: "रसोई के लिए नोट" },
  kitchenNotePh: { en: "Allergies, less spicy, no onion…", hi: "एलर्जी, कम तीखा, बिना प्याज़…" },
  offerCode: { en: "Have an offer code?", hi: "ऑफ़र कोड है?" },
  apply: { en: "Apply", hi: "लगाएँ" },
  checking: { en: "Checking", hi: "जाँच रहे हैं" },
  applied: { en: "applied", hi: "लग गया" },
  sendToKitchen: { en: "Send to kitchen", hi: "रसोई में भेजें" },
  goesOnBill: { en: "Goes on your table's bill. Pay once when you leave.", hi: "टेबल के बिल में जुड़ेगा। जाते समय एक बार भुगतान करें।" },
  payWhenPickup: { en: "Pay at the counter when you pick it up.", hi: "लेते समय काउंटर पर भुगतान करें।" },
  payBeforeKitchen: { en: "Pay at the counter or by UPI to start your order.", hi: "ऑर्डर शुरू करवाने के लिए काउंटर पर या UPI से भुगतान करें।" },
  cashOnlyNote: { en: "This cafe takes cash only.", hi: "यह कैफ़े सिर्फ़ नकद लेता है।" },
  sending: { en: "Sending…", hi: "भेज रहे हैं…" },
  bagEmpty: { en: "Your order is empty. Add something from the menu.", hi: "ऑर्डर ख़ाली है। मेन्यू से कुछ जोड़ें।" },
  orderFailed: { en: "Couldn't send your order. Check your internet and try again.", hi: "ऑर्डर नहीं गया। इंटरनेट देखें और फिर कोशिश करें।" },
  freeItem: { en: "Free item", hi: "मुफ़्त आइटम" },
  useFreeItem: { en: "Use it now (lowest-priced item is free)", hi: "अभी इस्तेमाल करें (सबसे सस्ता आइटम मुफ़्त)" },
  freeEarned: { en: "You've earned a free item.", hi: "आपने एक मुफ़्त आइटम कमा लिया है।" },
  stampsOf: { en: "stamps so far", hi: "स्टैम्प अब तक" },
  happyBetter: { en: "Happy hour saves you more, so the code isn't needed now.", hi: "हैप्पी आवर में ज़्यादा बचत है, इसलिए कोड की ज़रूरत नहीं।" },
  statusSent: { en: "Sent", hi: "भेजा" },
  statusPreparing: { en: "Preparing", hi: "बन रहा है" },
  statusReady: { en: "Ready", hi: "तैयार" },
  statusPaid: { en: "Paid", hi: "भुगतान हुआ" },
  orderCancelled: { en: "This order was cancelled. Ask the staff if you need help.", hi: "यह ऑर्डर रद्द हो गया। मदद के लिए स्टाफ़ से पूछें।" },
  readyNow: { en: "Your order is ready.", hi: "आपका ऑर्डर तैयार है।" },
  preparingNow: { en: "The kitchen is making your order.", hi: "रसोई में आपका ऑर्डर बन रहा है।" },
  showAtCounter: { en: "Show this at the counter", hi: "काउंटर पर यह दिखाएँ" },
  payByUpi: { en: "Pay by UPI", hi: "UPI से भुगतान करें" },
  upiNote: { en: "Opens your UPI app with the amount filled in.", hi: "आपका UPI ऐप रकम भरकर खुलेगा।" },
  receipt: { en: "Receipt", hi: "रसीद" },
  share: { en: "Share", hi: "शेयर करें" },
  cancelOrder: { en: "Cancel order", hi: "ऑर्डर रद्द करें" },
  cancelling: { en: "Cancelling…", hi: "रद्द कर रहे हैं…" },
  rateUs: { en: "Enjoyed it? Rate us on Google", hi: "पसंद आया? Google पर रेटिंग दें" },
  orderNotFound: { en: "We couldn't find this order. Ask the staff, or go back to the menu.", hi: "यह ऑर्डर नहीं मिला। स्टाफ़ से पूछें या मेन्यू पर लौटें।" },
  toPay: { en: "To pay", hi: "भुगतान बाकी" },
  paid: { en: "Paid", hi: "भुगतान हो गया" },
  billNo: { en: "Bill no.", hi: "बिल नं." },
  offers: { en: "Offers", hi: "ऑफ़र" },
  guest: { en: "Guest", hi: "मेहमान" },
  showUpiToStaff: { en: "Show the payment screen to the staff when you leave.", hi: "जाते समय भुगतान की स्क्रीन स्टाफ़ को दिखाएँ।" },
  billNotFound: { en: "We couldn't find this bill. Please ask the staff.", hi: "यह बिल नहीं मिला। कृपया स्टाफ़ से पूछें।" },
  yourTableBill: { en: "Your table bill", hi: "आपकी टेबल का बिल" },
  orderOnItsWay: { en: "Your order is with the cafe", hi: "आपका ऑर्डर कैफ़े के पास है" },
  view: { en: "View", hi: "देखें" },
  thanks: { en: "Thank you for visiting!", hi: "आने के लिए धन्यवाद!" },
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
