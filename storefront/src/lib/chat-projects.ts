import { bootstrap } from "./bootstrap";
import { sanitizeChatReply } from "./chat-paint";
import { getSqlite } from "./db";
import { chatAbsoluteImageUrl, chatProductImages } from "./product-image";
import { getSearchIndexPayload, type SearchIndexProduct } from "./search-index";
import { catalogSearchPrompt, expandSearchTerms, stripFillerWords } from "./search-synonyms";
import { consistentComparePaise } from "./mrp-display";

export const PROJECT_CARD_LIMIT = 10;

export type GuideLanguage = "en" | "hi" | "hinglish";

type Copy = Record<GuideLanguage, string>;

export type GuideCard = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  pricePaise: number;
  comparePaise: number | null;
  categoryName: string;
  qty: number;
  image: string | null;
};

type Bucket = {
  id: string;
  stageId: string;
  match: RegExp;
  pick: number;
};

type StageCopy = {
  id: string;
  title: Copy;
  items: Copy;
  keywords: string[];
};

type Chip = {
  label: string;
  query: string;
  bucketIds: string[];
  aliases?: string[];
};

type Guide = {
  id: string;
  intro: Copy;
  stages: StageCopy[];
  buckets: Bucket[];
  chips: Chip[];
  skip?: RegExp;
  terms: () => string[];
};

export type ProjectGuideHit = {
  id: number;
  slug: string;
  title: string;
  brand: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  imageUrl: string | null;
  inStock: boolean;
  qty: number;
};

export type ProjectGuideAction = {
  type: "prompt" | "category" | "view_all";
  label: string;
  query?: string;
  href?: string;
  categorySlug?: string | null;
  total?: number;
};

export type ProjectGuideResult = {
  reply: string;
  products: ProjectGuideHit[];
  cleanedQuery: string;
  expandedTerms: string[];
  prompt: string;
  actions: ProjectGuideAction[];
  projectContext: string;
  projectMarkers: string[];
  projectMinNumbered: number;
};

const ELECTRICAL_TERMS = new Set(["switch", "switch board", "socket", "plug", "mcb", "cover plate", "db", "concealed box"]);

const KITCHEN_TAIL =
  /\b(banana|banwana|banane|banani|banao|hardware|accessories|accessory|renovation)\b|\b(me|mein|mai|main)\s+kya\b|\bka\s+(saman|saaman|material)\b|\bke\s+liye\b/;
const KITCHEN_PRODUCT =
  /\b(chimneys?|hoods?|sinks?|baskets?|faucets?|mixers?|hinges?|channels?|tandem|skirtings?|plywoods?|hdhmr|adhesives?|laminates?|gola|waste|pull-?outs?|bottles?|handles?|locks?|ebco|hettich)\b/;
const COLOUR_WORD =
  /\b(yellow|peela|pila|peele|blue|neela|nila|neele|green|hara|hare|red|laal|lal|grey|gray|ivory|cream|off\s*white|white|safed|safaid|pink|gulabi|orange|narangi|brown|bhoora|bhura|purple|violet|lavender|black|kala|kaala)\b/;
const PAINT_BLOCK =
  /\b(need paint|want paint|dont need primer|don't need primer|do not need primer|not primer|i need paint)\b/;

function kitchenTerms(): string[] {
  return expandSearchTerms("modular kitchen").filter((term) => !ELECTRICAL_TERMS.has(term));
}

function staticTerms(terms: string[]): () => string[] {
  return () => terms;
}

const GUIDES: Guide[] = [
  {
    id: "kitchen",
    intro: {
      en: "Modular kitchen, stage by stage.",
      hinglish: "Modular kitchen banane ke liye yeh stages dekho.",
      hi: "मॉड्यूलर किचन के लिए ये स्टेज देखें.",
    },
    stages: [
      {
        id: "carcass",
        title: { en: "Carcass / Boards & Adhesive", hinglish: "Carcass / Boards aur Adhesive", hi: "कारकस / बोर्ड और एडहेसिव" },
        items: {
          en: "BWP/BWR plywood (18mm/19mm), HDHMR, back ply (6mm/8mm), Fevicol/wood adhesive, edge banding.",
          hinglish: "BWP/BWR plywood (18mm/19mm), HDHMR, back ply (6mm/8mm), Fevicol/wood adhesive, edge banding.",
          hi: "BWP/BWR प्लाइवुड (18mm/19mm), HDHMR, बैक प्लाइ (6mm/8mm), फेविकॉल/वुड एडहेसिव, एज बैंडिंग.",
        },
        keywords: ["bwp", "hdhmr", "adhesive", "plywood", "mdf"],
      },
      {
        id: "shutters",
        title: { en: "Shutters & Profiles", hinglish: "Shutters aur Profiles", hi: "शटर और प्रोफाइल" },
        items: {
          en: "HDHMR/ply with laminate or acrylic, aluminium glass shutter profiles, Gola/profile handles.",
          hinglish: "HDHMR/ply pe laminate ya acrylic, aluminium glass shutter profiles, Gola/profile handles.",
          hi: "HDHMR/प्लाइ पर लैमिनेट या एक्रिलिक, एल्युमिनियम ग्लास शटर प्रोफाइल, गोला/प्रोफाइल हैंडल.",
        },
        keywords: ["shutter", "gola", "laminate", "profile"],
      },
      {
        id: "hardware",
        title: { en: "Core Hardware", hinglish: "Core Hardware", hi: "मुख्य हार्डवेयर" },
        items: {
          en: "Soft-close hinges, telescopic drawer channels / tandem box systems, cabinet lift-up fittings, PVC skirting and legs, screws.",
          hinglish: "Soft-close hinges, telescopic channel / tandem box, cabinet lift-up, PVC skirting aur legs, screws.",
          hi: "सॉफ्ट-क्लोज़ हिंज, टेलीस्कोपिक चैनल / टैंडम बॉक्स, कैबिनेट लिफ्ट-अप, PVC स्कर्टिंग और लेग्स, स्क्रू.",
        },
        keywords: ["hinge", "tandem", "telescopic", "skirting", "lift"],
      },
      {
        id: "accessories",
        title: { en: "Kitchen Accessories", hinglish: "Kitchen Accessories", hi: "किचन एक्सेसरीज़" },
        items: {
          en: "SS kitchen baskets, bottle pull-outs, magic corners, pantry/larder units, pull-out waste bins, dish drainers, wicker baskets.",
          hinglish: "SS kitchen baskets, bottle pull-out, magic corner, pantry/larder, pull-out waste bin, dish drainer, wicker basket.",
          hi: "SS किचन बास्केट, बॉटल पुल-आउट, मैजिक कॉर्नर, पैंट्री/लार्डर, पुल-आउट वेस्ट बिन, डिश ड्रेनर, विकर बास्केट.",
        },
        keywords: ["basket", "bottle", "magic", "pantry", "waste", "drainer", "wicker"],
      },
      {
        id: "sink",
        title: { en: "Sink & Plumbing", hinglish: "Sink aur Plumbing", hi: "सिंक और प्लंबिंग" },
        items: {
          en: "Quartz/SS kitchen sink, pull-out kitchen faucet/mixer, waste coupling and angle cocks.",
          hinglish: "Quartz/SS kitchen sink, pull-out kitchen faucet/mixer, waste coupling aur angle cock.",
          hi: "क्वार्ट्ज/SS किचन सिंक, पुल-आउट किचन फॉसेट/मिक्सर, वेस्ट कपलिंग और एंगल कॉक.",
        },
        keywords: ["sink", "faucet", "quartz", "coupling"],
      },
      {
        id: "appliances",
        title: { en: "Appliances, Lighting & Finishing", hinglish: "Appliances, Lighting aur Finishing", hi: "अप्लायंसेज, लाइटिंग और फिनिशिंग" },
        items: {
          en: "Kitchen chimney, cabinet LED light driver, backsplash tiles and tile adhesive, silicone sealant.",
          hinglish: "Kitchen chimney, cabinet LED light driver, backsplash tiles aur tile adhesive, silicone sealant.",
          hi: "किचन चिमनी, कैबिनेट LED लाइट ड्राइवर, बैकस्प्लैश टाइल और टाइल एडहेसिव, सिलिकॉन सीलेंट.",
        },
        keywords: ["chimney", "light", "silicone", "sealant"],
      },
    ],
    buckets: [
      { id: "chimney", stageId: "appliances", pick: 1, match: /kitchen chimney/ },
      { id: "duct", stageId: "appliances", pick: 0, match: /chimney duct/ },
      { id: "light", stageId: "appliances", pick: 0, match: /cabinet light driver/ },
      { id: "sink", stageId: "sink", pick: 1, match: /kitchen sink|ss sink|quartz kitchen|pullout kitchen faucet|drainboard ss/ },
      { id: "coupling", stageId: "sink", pick: 0, match: /waste coupling/ },
      { id: "waste", stageId: "accessories", pick: 1, match: /waste bin/ },
      { id: "baskets", stageId: "accessories", pick: 2, match: /kitchen basket|bottle pullout|magic corner|pantry and larder|larder unit|dish drainer|wicker basket|corner and side pullout/ },
      { id: "skirting", stageId: "hardware", pick: 0, match: /skirting/ },
      { id: "hinges", stageId: "hardware", pick: 1, match: /cabinet hinge|corner hinge/ },
      { id: "lift", stageId: "hardware", pick: 0, match: /lift-up|lift up/ },
      { id: "channels", stageId: "hardware", pick: 2, match: /telescopic|tandem box|drawer runner/ },
      { id: "shutters", stageId: "shutters", pick: 0, match: /shutter profile|gola|decorative laminate|profile handle/ },
      { id: "plywood", stageId: "carcass", pick: 2, match: /bwp|bwr|hdhmr/ },
      { id: "adhesive", stageId: "carcass", pick: 0, match: /wood adhesive/ },
      { id: "boards", stageId: "carcass", pick: 0, match: /plywood|mdf board|boilo|calibrated/ },
      { id: "finish", stageId: "appliances", pick: 0, match: /silicone sealant|tile adhesive/ },
    ],
    chips: [
      { label: "Plywood & HDHMR", query: "Plywood & HDHMR", bucketIds: ["plywood", "adhesive", "boards"] },
      { label: "Hinges & Channels", query: "Hinges & Channels", bucketIds: ["hinges", "lift", "channels"] },
      { label: "Kitchen Baskets & Pullouts", query: "Kitchen Baskets & Pullouts", bucketIds: ["baskets", "waste"] },
      { label: "Sinks & Faucets", query: "Sinks & Faucets", bucketIds: ["sink", "coupling"] },
      { label: "Kitchen Chimneys", query: "Kitchen Chimneys", bucketIds: ["chimney", "duct", "light"], aliases: ["kitchen chimney", "kitchen chimneys"] },
    ],
    skip: /modular switch|socket|power outlet|mcb|distribution board|concealed box|cover plate|junction and concealed/,
    terms: kitchenTerms,
  },
  {
    id: "wardrobe",
    intro: {
      en: "Wardrobe / almirah, stage by stage.",
      hinglish: "Almirah banane ke liye yeh stages dekho.",
      hi: "अलमारी के लिए ये स्टेज देखें.",
    },
    stages: [
      {
        id: "boards",
        title: { en: "Carcass & Boards", hinglish: "Carcass aur Boards", hi: "कारकस और बोर्ड" },
        items: {
          en: "BWP/BWR plywood or HDHMR/MDF, wood adhesive, edge banding, and laminate for the shutters.",
          hinglish: "BWP/BWR plywood ya HDHMR/MDF, wood adhesive, edge banding, aur shutter ke liye laminate.",
          hi: "BWP/BWR प्लाइवुड या HDHMR/MDF, वुड एडहेसिव, एज बैंडिंग, और शटर के लिए लैमिनेट.",
        },
        keywords: ["hdhmr", "bwp", "plywood", "laminate", "adhesive"],
      },
      {
        id: "shutters",
        title: { en: "Shutters & Profiles", hinglish: "Shutters aur Profiles", hi: "शटर और प्रोफाइल" },
        items: {
          en: "Laminate or acrylic shutters, aluminium profiles, Gola/profile handles.",
          hinglish: "Laminate ya acrylic shutters, aluminium profiles, Gola/profile handles.",
          hi: "लैमिनेट या एक्रिलिक शटर, एल्युमिनियम प्रोफाइल, गोला/प्रोफाइल हैंडल.",
        },
        keywords: ["laminate", "gola", "profile", "shutter"],
      },
      {
        id: "hardware",
        title: { en: "Hardware & Rails", hinglish: "Hardware aur Rails", hi: "हार्डवेयर और रेल" },
        items: {
          en: "Soft-close hinges, telescopic channels, wardrobe rails and brackets, cupboard and drawer locks.",
          hinglish: "Soft-close hinges, telescopic channel, wardrobe rail aur bracket, cupboard/drawer lock.",
          hi: "सॉफ्ट-क्लोज़ हिंज, टेलीस्कोपिक चैनल, वॉर्डरोब रेल और ब्रैकेट, अलमारी/दराज का ताला.",
        },
        keywords: ["rail", "hinge", "lock", "channel", "tandem"],
      },
      {
        id: "interior",
        title: { en: "Interiors", hinglish: "Andar ka storage", hi: "अंदर का स्टोरेज" },
        items: {
          en: "Tie and belt racks, wicker baskets, pull-out shelves, ironing-board pullout.",
          hinglish: "Tie/belt rack, wicker basket, pull-out shelf, ironing-board pullout.",
          hi: "टाई/बेल्ट रैक, विकर बास्केट, पुल-आउट शेल्फ, इस्त्री बोर्ड पुलआउट.",
        },
        keywords: ["tie", "wicker", "ironing", "belt"],
      },
      {
        id: "light",
        title: { en: "Lighting", hinglish: "Lighting", hi: "लाइटिंग" },
        items: {
          en: "Cabinet LED light driver for the hanging section.",
          hinglish: "Hanging section ke liye cabinet LED light driver.",
          hi: "हैंगिंग सेक्शन के लिए कैबिनेट LED लाइट ड्राइवर.",
        },
        keywords: ["light", "led"],
      },
    ],
    buckets: [
      { id: "rails", stageId: "hardware", pick: 2, match: /wardrobe rail/ },
      { id: "locks", stageId: "hardware", pick: 1, match: /cupboard and drawer lock/ },
      { id: "interiors", stageId: "interior", pick: 2, match: /tie and belt|ironing board|wicker basket/ },
      { id: "hinges", stageId: "hardware", pick: 1, match: /cabinet hinge|lift-up|lift up/ },
      { id: "channels", stageId: "hardware", pick: 1, match: /telescopic|tandem box/ },
      { id: "shutters", stageId: "shutters", pick: 1, match: /gola|decorative laminate|shutter profile/ },
      { id: "light", stageId: "light", pick: 1, match: /cabinet light driver/ },
      { id: "boards", stageId: "boards", pick: 2, match: /plywood|hdhmr|mdf board|wood adhesive/ },
    ],
    chips: [
      { label: "Wardrobe Boards", query: "Wardrobe Boards", bucketIds: ["boards"] },
      { label: "Wardrobe Rails", query: "Wardrobe Rails", bucketIds: ["rails"] },
      { label: "Wardrobe Hinges", query: "Wardrobe Hinges", bucketIds: ["hinges", "channels"] },
      { label: "Cupboard Locks", query: "Cupboard Locks", bucketIds: ["locks"] },
    ],
    skip: /kitchen chimney|kitchen sink|modular switch|distribution board/,
    terms: staticTerms(["wardrobe", "almirah", "wardrobe rail", "soft close hinge", "telescopic channel", "hdhmr", "plywood"]),
  },
  {
    id: "bathroom",
    intro: {
      en: "Bathroom and sanitary, stage by stage.",
      hinglish: "Bathroom banane ke liye yeh stages dekho.",
      hi: "बाथरूम के लिए ये स्टेज देखें.",
    },
    stages: [
      {
        id: "wc",
        title: { en: "WC & Basins", hinglish: "WC aur Basin", hi: "WC और बेसिन" },
        items: {
          en: "Wall-hung or floor WC, wash basin, concealed cistern, flush plate.",
          hinglish: "Wall-hung ya floor WC, wash basin, concealed cistern, flush plate.",
          hi: "वॉल-हंग या फ्लोर WC, वॉश बेसिन, कन्सील्ड सिस्टर्न, फ्लश प्लेट.",
        },
        keywords: ["wc", "basin", "cistern", "flush"],
      },
      {
        id: "faucet",
        title: { en: "Faucets & Showers", hinglish: "Faucet aur Shower", hi: "फॉसेट और शावर" },
        items: {
          en: "Basin mixer, wall mixer, overhead shower, health faucet, bib cock.",
          hinglish: "Basin mixer, wall mixer, overhead shower, health faucet, bib cock.",
          hi: "बेसिन मिक्सर, वॉल मिक्सर, ओवरहेड शावर, हेल्थ फॉसेट, बिब कॉक.",
        },
        keywords: ["mixer", "shower", "faucet", "bib"],
      },
      {
        id: "pipe",
        title: { en: "Pipes & Fittings", hinglish: "Pipe aur Fitting", hi: "पाइप और फिटिंग" },
        items: {
          en: "CPVC pipe, elbows, tees, couplers, angle cock, connection hose.",
          hinglish: "CPVC pipe, elbow, tee, coupler, angle cock, connection hose.",
          hi: "CPVC पाइप, एल्बो, टी, कपलर, एंगल कॉक, कनेक्शन होज़.",
        },
        keywords: ["cpvc", "elbow", "coupler", "angle"],
      },
      {
        id: "drain",
        title: { en: "Drainage", hinglish: "Drainage", hi: "ड्रेनेज" },
        items: {
          en: "Bottle trap, waste coupling, floor drain or grating.",
          hinglish: "Bottle trap, waste coupling, floor drain ya grating.",
          hi: "बॉटल ट्रैप, वेस्ट कपलिंग, फ्लोर ड्रेन या ग्रेटिंग.",
        },
        keywords: ["trap", "drain", "waste"],
      },
      {
        id: "accessories",
        title: { en: "Accessories", hinglish: "Bathroom accessories", hi: "बाथरूम एक्सेसरीज़" },
        items: {
          en: "Towel rail, soap holder, tissue holder.",
          hinglish: "Towel rail, soap holder, tissue holder.",
          hi: "तौलिया रॉड, सोप होल्डर, टिशू होल्डर.",
        },
        keywords: ["towel", "soap", "tissue"],
      },
    ],
    buckets: [
      { id: "wc", stageId: "wc", pick: 2, match: /wall hung wc|wash basin|concealed cistern|flush plate/ },
      { id: "faucet", stageId: "faucet", pick: 2, match: /wall mixer|basin mixer|overhead shower|health faucet|hand shower|pillar and bib|shower system|bath tub spout/ },
      { id: "pipe", stageId: "pipe", pick: 2, match: /cpvc|pvc swr|pvc solvent/ },
      { id: "drain", stageId: "drain", pick: 2, match: /bottle trap|floor drain|waste coupling/ },
      { id: "angle", stageId: "pipe", pick: 1, match: /angle and stop cock/ },
      { id: "accessories", stageId: "accessories", pick: 1, match: /towel rail|soap and tissue|detergent holder/ },
    ],
    chips: [
      { label: "WCs & Basins", query: "WCs & Basins", bucketIds: ["wc"] },
      { label: "Faucets & Showers", query: "Faucets & Showers", bucketIds: ["faucet"] },
      { label: "CPVC Pipes", query: "CPVC Pipes", bucketIds: ["pipe", "angle"] },
      { label: "Towel Rails", query: "Towel Rails", bucketIds: ["accessories"] },
    ],
    skip: /kitchen/,
    terms: staticTerms(["bathroom", "wc", "wash basin", "health faucet", "cpvc", "shower", "towel rail"]),
  },
  {
    id: "painting",
    intro: {
      en: "Room painting, stage by stage. For a colour, ask for yellow paint or any shade and use the Shade Card.",
      hinglish: "Room paint karwane ke liye yeh stages dekho. Colour ke liye yellow paint jaisa poochho, Shade Card khulega.",
      hi: "कमरे की पेंटिंग के लिए ये स्टेज देखें. रंग के लिए येलो पेंट पूछें, Shade Card खुलेगा.",
    },
    stages: [
      {
        id: "prep",
        title: { en: "Surface prep", hinglish: "Surface prep", hi: "सतह की तैयारी" },
        items: {
          en: "Wall putty, sandpaper, and crack fill where the wall is open.",
          hinglish: "Wall putty, sandpaper, aur jahan crack ho wahan crack fill.",
          hi: "वॉल पुट्टी, सैंडपेपर, और दरार पर क्रैक फिल.",
        },
        keywords: ["putty", "sandpaper", "crack"],
      },
      {
        id: "primer",
        title: { en: "Primer", hinglish: "Primer", hi: "प्राइमर" },
        items: {
          en: "Interior or exterior primer only for the coat under the finish. This is not the colour coat.",
          hinglish: "Finish ke neeche interior ya exterior primer. Yeh colour coat nahi hai.",
          hi: "फिनिश के नीचे इंटीरियर या एक्सटीरियर प्राइमर. यह रंग वाला कोट नहीं है.",
        },
        keywords: ["primer"],
      },
      {
        id: "finish",
        title: { en: "Finish paint", hinglish: "Finish paint", hi: "फिनिश पेंट" },
        items: {
          en: "Interior emulsion, exterior emulsion, or enamel. Pick the colour on the Shade Card.",
          hinglish: "Interior emulsion, exterior emulsion, ya enamel. Colour Shade Card se choose karo.",
          hi: "इंटीरियर इमल्शन, एक्सटीरियर इमल्शन, या इनेमल. रंग Shade Card से चुनें.",
        },
        keywords: ["emulsion", "enamel", "distemper"],
      },
      {
        id: "tools",
        title: { en: "Tools", hinglish: "Tools", hi: "टूल्स" },
        items: {
          en: "Brushes, rollers, and masking before you roll.",
          hinglish: "Brush, roller, aur masking tape.",
          hi: "ब्रश, रोलर, और मास्किंग टेप.",
        },
        keywords: ["brush", "roller", "accessor"],
      },
    ],
    buckets: [
      { id: "putty", stageId: "prep", pick: 2, match: /wall putty|sandpaper/ },
      { id: "primer", stageId: "primer", pick: 1, match: /interior primer|exterior primer|metal and wood primer/ },
      { id: "interior", stageId: "finish", pick: 2, match: /interior emulsion|distemper/ },
      { id: "exterior", stageId: "finish", pick: 2, match: /exterior emulsion/ },
      { id: "enamel", stageId: "finish", pick: 1, match: /synthetic enamel/ },
      { id: "tools", stageId: "tools", pick: 2, match: /paint brush|roller|painting accessor/ },
    ],
    chips: [
      { label: "Wall Putty", query: "Wall Putty", bucketIds: ["putty"] },
      { label: "Interior Emulsion", query: "Interior Emulsion", bucketIds: ["interior"] },
      { label: "Exterior Emulsion", query: "Exterior Emulsion", bucketIds: ["exterior"] },
      { label: "Brushes & Rollers", query: "Brushes & Rollers", bucketIds: ["tools"] },
    ],
    skip: /damp proof|waterproof coating|cementitious waterproof/,
    terms: staticTerms(["wall putty", "interior emulsion", "exterior emulsion", "enamel", "paint brush", "roller", "shade card"]),
  },
  {
    id: "tiling",
    intro: {
      en: "Floor and wall tiling, stage by stage.",
      hinglish: "Tile lagwane ke liye yeh stages dekho.",
      hi: "टाइल लगाने के लिए ये स्टेज देखें.",
    },
    stages: [
      {
        id: "tiles",
        title: { en: "Tiles", hinglish: "Tiles", hi: "टाइल" },
        items: {
          en: "Floor tiles and wall tiles for the wet and dry areas.",
          hinglish: "Floor tiles aur wall tiles, geele aur sookhe area ke liye.",
          hi: "गीले और सूखे एरिया के लिए फ्लोर टाइल और वॉल टाइल.",
        },
        keywords: ["vitrified", "ceramic", "floor tile", "wall tile"],
      },
      {
        id: "adhesive",
        title: { en: "Adhesive", hinglish: "Tile adhesive", hi: "टाइल एडहेसिव" },
        items: {
          en: "Tile adhesive for the tile size, and a large-format adhesive where the tile is big.",
          hinglish: "Tile size ke hisaab se tile adhesive. Badi tile ho to large-format adhesive.",
          hi: "टाइल के साइज़ के हिसाब से टाइल एडहेसिव. बड़ी टाइल पर लार्ज-फॉर्मैट एडहेसिव.",
        },
        keywords: ["adhesive", "tile adhesive"],
      },
      {
        id: "grout",
        title: { en: "Grout & spacers", hinglish: "Grout aur spacer", hi: "ग्राउट और स्पेसर" },
        items: {
          en: "Epoxy or cement grout, plus tile spacers.",
          hinglish: "Epoxy ya cement grout, aur tile spacer.",
          hi: "एपॉक्सी या सीमेंट ग्राउट, और टाइल स्पेसर.",
        },
        keywords: ["grout", "spacer"],
      },
      {
        id: "tools",
        title: { en: "Tools", hinglish: "Tools", hi: "टूल्स" },
        items: {
          en: "Trowel, tile levelling clips, and a clean surface before fixing.",
          hinglish: "Trowel, tile levelling clip, aur saaf surface.",
          hi: "ट्रॉवेल, टाइल लेवलिंग क्लिप, और साफ सतह.",
        },
        keywords: ["trowel", "levelling", "level"],
      },
    ],
    buckets: [
      { id: "grout", stageId: "grout", pick: 2, match: /tile grout|grout/ },
      { id: "spacer", stageId: "grout", pick: 2, match: /tile spacer|tile levelling/ },
      { id: "adhesive", stageId: "adhesive", pick: 3, match: /tile adhesive|epoxy adhesive/ },
      { id: "tools", stageId: "tools", pick: 2, match: /trowel/ },
      { id: "cleaner", stageId: "tools", pick: 1, match: /tile cleaner/ },
      { id: "tiles", stageId: "tiles", pick: 2, match: /vitrified tile|ceramic tile|floor tile|wall tile/ },
    ],
    chips: [
      { label: "Tile Adhesive", query: "Tile Adhesive", bucketIds: ["adhesive"], aliases: ["tile adhesive"] },
      { label: "Epoxy Grout", query: "Epoxy Grout", bucketIds: ["grout"] },
      { label: "Tile Spacers", query: "Tile Spacers", bucketIds: ["spacer"] },
      { label: "Trowels", query: "Trowels", bucketIds: ["tools"] },
    ],
    terms: staticTerms(["tile adhesive", "epoxy grout", "tile spacer", "trowel", "floor tiles", "wall tiles"]),
  },
  {
    id: "waterproof",
    intro: {
      en: "Waterproofing, stage by stage.",
      hinglish: "Waterproofing / seelan ke liye yeh stages dekho.",
      hi: "वाटरप्रूफिंग के लिए ये स्टेज देखें.",
    },
    stages: [
      {
        id: "coating",
        title: { en: "Coating", hinglish: "Coating", hi: "कोटिंग" },
        items: {
          en: "Acrylic damp-proof coating or a cementitious waterproof coating on the terrace, bathroom, or damp wall.",
          hinglish: "Terrace, bathroom, ya seelan wali deewar pe acrylic damp-proof ya cementitious waterproof coating.",
          hi: "छत, बाथरूम, या सीलन वाली दीवार पर एक्रिलिक डैम्प-प्रूफ या सीमेंटिटियस वाटरप्रूफ कोटिंग.",
        },
        keywords: ["damp", "cementitious", "waterproof", "coating"],
      },
      {
        id: "compound",
        title: { en: "Compound", hinglish: "Compound", hi: "कंपाउंड" },
        items: {
          en: "Integral waterproofing compound in the mortar, or SBR bonding agent.",
          hinglish: "Mortar mein integral waterproofing compound, ya SBR bonding agent.",
          hi: "मोर्टार में इंटीग्रल वाटरप्रूफिंग कंपाउंड, या SBR बॉन्डिंग एजेंट.",
        },
        keywords: ["integral", "sbr", "compound"],
      },
      {
        id: "crack",
        title: { en: "Cracks", hinglish: "Cracks", hi: "दरार" },
        items: {
          en: "Crack-fill compound, then the coating over it.",
          hinglish: "Pehle crack fill, phir upar coating.",
          hi: "पहले क्रैक फिल, फिर ऊपर कोटिंग.",
        },
        keywords: ["crack"],
      },
      {
        id: "sealant",
        title: { en: "Sealant", hinglish: "Sealant", hi: "सीलेंट" },
        items: {
          en: "Silicone or a general sealant at joints and window edges.",
          hinglish: "Joints aur window edge pe silicone ya general sealant.",
          hi: "जॉइंट और खिड़की के किनारे पर सिलिकॉन या जनरल सीलेंट.",
        },
        keywords: ["silicone", "sealant"],
      },
    ],
    buckets: [
      { id: "coating", stageId: "coating", pick: 3, match: /damp proof|cementitious waterproof/ },
      { id: "compound", stageId: "compound", pick: 2, match: /integral waterproof|sbr latex/ },
      { id: "crack", stageId: "crack", pick: 2, match: /crack fill/ },
      { id: "sealant", stageId: "sealant", pick: 2, match: /silicone sealant|sealant putt|general purpose sealant/ },
      { id: "primer", stageId: "coating", pick: 1, match: /waterproofing primer/ },
    ],
    chips: [
      { label: "Damp Proof Coating", query: "Damp Proof Coating", bucketIds: ["coating"] },
      { label: "Waterproof Compound", query: "Waterproof Compound", bucketIds: ["compound"] },
      { label: "Crack Fill", query: "Crack Fill", bucketIds: ["crack"] },
      { label: "Silicone Sealant", query: "Silicone Sealant", bucketIds: ["sealant"], aliases: ["silicone sealant"] },
    ],
    terms: staticTerms(["waterproofing", "damp proof", "crack fill", "silicone sealant", "sbr", "seepage"]),
  },
  {
    id: "electrical",
    intro: {
      en: "Electrical wiring, stage by stage.",
      hinglish: "Ghar ki wiring ke liye yeh stages dekho.",
      hi: "बिजली की वायरिंग के लिए ये स्टेज देखें.",
    },
    stages: [
      {
        id: "wire",
        title: { en: "Wires", hinglish: "Wire", hi: "तार" },
        items: {
          en: "Single-core FR or FR-LSH house wire, sized for the load.",
          hinglish: "Load ke hisaab se single-core FR ya FR-LSH house wire.",
          hi: "लोड के हिसाब से सिंगल-कोर FR या FR-LSH हाउस वायर.",
        },
        keywords: ["fr wire", "fr-lsh", "single core", "flexible"],
      },
      {
        id: "conduit",
        title: { en: "Conduit", hinglish: "Conduit", hi: "कंड्यूट" },
        items: {
          en: "Casing-capping or flexible conduit, with bends and collars.",
          hinglish: "Casing-capping ya flexible conduit, bends aur collars ke saath.",
          hi: "केसिंग-कैपिंग या फ्लेक्सिबल कंड्यूट, बेंड और कॉलर के साथ.",
        },
        keywords: ["conduit", "casing"],
      },
      {
        id: "box",
        title: { en: "Boxes", hinglish: "Box", hi: "बॉक्स" },
        items: {
          en: "Junction and concealed boxes at each point.",
          hinglish: "Har point pe junction ya concealed box.",
          hi: "हर पॉइंट पर जंक्शन या कन्सील्ड बॉक्स.",
        },
        keywords: ["junction", "concealed"],
      },
      {
        id: "protection",
        title: { en: "Protection", hinglish: "Protection", hi: "प्रोटेक्शन" },
        items: {
          en: "MCB, RCCB/RCBO, and a distribution board.",
          hinglish: "MCB, RCCB/RCBO, aur distribution board.",
          hi: "MCB, RCCB/RCBO, और डिस्ट्रीब्यूशन बोर्ड.",
        },
        keywords: ["mcb", "rccb", "distribution"],
      },
      {
        id: "points",
        title: { en: "Switches & sockets", hinglish: "Switch aur socket", hi: "स्विच और सॉकेट" },
        items: {
          en: "Modular switches and sockets after the wire is in.",
          hinglish: "Wire daalne ke baad modular switch aur socket.",
          hi: "तार डालने के बाद मॉड्यूलर स्विच और सॉकेट.",
        },
        keywords: ["switch", "socket"],
      },
    ],
    buckets: [
      { id: "wire", stageId: "wire", pick: 3, match: /single core fr|fr-lsh|low smoke wire|flexible cable/ },
      { id: "conduit", stageId: "conduit", pick: 2, match: /casing capping|flexible conduit|conduit bend/ },
      { id: "box", stageId: "box", pick: 2, match: /junction and concealed|concealed box/ },
      { id: "protection", stageId: "protection", pick: 2, match: /mcb|rcbo|rccb|distribution board/ },
      { id: "switches", stageId: "points", pick: 1, match: /modular switch|socket|power outlet/ },
    ],
    chips: [
      { label: "House Wire", query: "House Wire", bucketIds: ["wire"], aliases: ["house wire"] },
      { label: "Conduit", query: "Conduit", bucketIds: ["conduit"] },
      { label: "MCB & DB", query: "MCB & DB", bucketIds: ["protection"] },
      { label: "Switches & Sockets", query: "Switches & Sockets", bucketIds: ["switches"] },
    ],
    skip: /camera|nvr|poe network|router|ceiling fan|cctv|bullet|dome/,
    terms: staticTerms(["house wire", "fr wire", "conduit", "mcb", "distribution board", "modular switch", "socket"]),
  },
];

const chipIndex = new Map<string, { guide: Guide; chip: Chip }>();
for (const guide of GUIDES) {
  for (const chip of guide.chips) {
    for (const phrase of [chip.label, chip.query, ...(chip.aliases || [])]) {
      const key = normKey(phrase);
      if (key && !chipIndex.has(key)) chipIndex.set(key, { guide, chip });
    }
  }
}

export function normKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function foldLatin(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectGuideLanguage(raw: string): GuideLanguage {
  if (/[\u0900-\u097f]/.test(raw)) return "hi";
  const fold = foldLatin(raw);
  if (/\b(hai|hain|kya|lagta|lagti|lagte|lagwana|lagana|lagwane|banana|banwana|banane|banao|karwana|karana|karwa|saman|saaman|chahiye|ghar|nahi|nahin|mera|meri|mein|bijli|seelan|almari)\b/.test(fold)) {
    return "hinglish";
  }
  if (/\balmirah\b/.test(fold) && !/\bwardrobe\b/.test(fold)) return "hinglish";
  return "en";
}

function leftover(fold: string, nouns: RegExp): string {
  return fold
    .replace(nouns, " ")
    .replace(/\b(the|a|an|for|my|our|please|in|of|and|with|full|complete|new|poora|pura|modular)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesKitchen(raw: string, fold: string): boolean {
  if (/किचन/.test(raw)) {
    const tail = /में\s*क्या|क्या\s*क्या|बनान|का\s*सामान|के\s*लिए|हार्डवेयर|एक्सेसरी/;
    if (/चिमनी|सिंक|बास्केट|नल|काज/.test(raw) && !tail.test(raw)) return false;
    return true;
  }
  if (!/\bkitchens?\b/.test(fold)) return false;
  if (KITCHEN_TAIL.test(fold)) return true;
  if (KITCHEN_PRODUCT.test(fold)) return false;
  return leftover(fold, /\bkitchens?\b/g).length === 0;
}

function matchesWardrobe(raw: string, fold: string): boolean {
  if (/अलमारी|अलमारि/.test(raw)) {
    if (/रेल|काज|ताला/.test(raw) && !/में\s*क्या|बनान|का\s*सामान/.test(raw)) return false;
    return true;
  }
  if (!/\b(wardrobes?|almirahs?|almaris?|almari|cupboards?)\b/.test(fold)) return false;
  if (/\b(banana|banwana|banane|banao|hardware|accessories|renovation)\b|\b(me|mein)\s+kya\b|\bka\s+(saman|saaman|material)\b/.test(fold)) return true;
  if (/\b(rails?|hinges?|locks?|channels?|handles?)\b/.test(fold)) return false;
  return leftover(fold, /\b(wardrobes?|almirahs?|almaris?|almari|cupboards?)\b/g).length === 0;
}

function matchesBathroom(raw: string, fold: string): boolean {
  if (/बाथरूम|बाथ\s*रूम|वॉशरूम|वाशरूम|सैनिटरी/.test(raw)) return true;
  if (/\b(bathrooms?|washrooms?|sanitary)\b/.test(fold)) {
    if (/\b(faucet|shower|basin|cistern|wc|commode|tap|seat)\b/.test(fold) && !/\b(banana|banwana|renovation)\b|\bme\s+kya\b|\bka\s+saman\b/.test(fold)) return false;
    return true;
  }
  if (!/\btoilets?\b/.test(fold)) return false;
  if (/\b(seat|bowl|paper|brush|western|english|indian|desi|commode)\b/.test(fold)) return false;
  if (/\b(banana|banwana|renovation)\b|\bme\s+kya\b|\bka\s+saman\b/.test(fold)) return true;
  return /^toilets?$/.test(fold);
}

function paintingBlocked(fold: string): boolean {
  if (PAINT_BLOCK.test(fold)) return true;
  if (/\bprimers?\b/.test(fold)) return true;
  return COLOUR_WORD.test(fold) && /\b(paints?|emulsion|enamel|distemper|primer)\b/.test(fold);
}

function matchesPainting(raw: string, fold: string): boolean {
  if (paintingBlocked(fold)) return false;
  if (/पेंटिंग|पेंट\s*करव|दीवार\s*पेंट|घर\s*की\s*पेंट/.test(raw)) return true;
  return /\b(room\s+paints?|ghar\s+paints?|wall\s+paints?|room\s+painting|ghar\s+ki\s+painting|painting\s+me\s+kya|paint\s+karwana|paint\s+karana|paint\s+karwa)\b/.test(fold);
}

function matchesTiling(raw: string, fold: string): boolean {
  if (/टाइल/.test(raw)) return !/एडहेसिव|ग्राउट/.test(raw) || /लगान|क्या/.test(raw);
  const project = /\btiling\b|\btiles?\s+(lagwana|lagana|lagwane)\b|\b(floor|wall)\s+tiles?\b|\btiles?\s+me\s+kya\b|\btile\s+ka\s+saman\b/.test(fold);
  if (project) return true;
  if (/^(floor |wall )?tiles?$/.test(fold)) return true;
  return false;
}

function matchesWaterproof(raw: string, fold: string): boolean {
  if (/सीलन|वाटरप्रूफ|सीपेज|नमी/.test(raw)) return true;
  if (/\b(seelan|seepage|dampness)\b/.test(fold)) return true;
  if (/\bwaterproofing\b|\bwater\s+proofing\b|\bwaterproof\b/.test(fold)) {
    if (/\b(primer|sealant|adhesive|coating|compound)\b/.test(fold) && !/\b(me\s+kya|kya\s+lagta|banana|karwana)\b/.test(fold)) return false;
    return true;
  }
  return false;
}

function matchesElectrical(raw: string, fold: string): boolean {
  if (/वायरिंग/.test(raw)) return true;
  return /\belectrical\s+wiring\b|\bhouse\s+wiring\b|\bghar\s+ki\s+wiring\b|\bbijli\s+ka\s+(saman|saaman)\b|\belectrical\s+me\s+kya\b|^wirings?$/.test(fold);
}

const MATCHERS: { id: string; test: (raw: string, fold: string) => boolean }[] = [
  { id: "kitchen", test: matchesKitchen },
  { id: "wardrobe", test: matchesWardrobe },
  { id: "bathroom", test: matchesBathroom },
  { id: "painting", test: matchesPainting },
  { id: "tiling", test: matchesTiling },
  { id: "waterproof", test: matchesWaterproof },
  { id: "electrical", test: matchesElectrical },
];

export function matchProjectGuideId(query: string): string | null {
  const raw = query.trim();
  if (!raw) return null;
  const fold = foldLatin(raw);
  return MATCHERS.find((matcher) => matcher.test(raw, fold))?.id || null;
}

function guideById(id: string): Guide | undefined {
  return GUIDES.find((guide) => guide.id === id);
}

export function compareGuideCards(a: GuideCard, b: GuideCard): number {
  const stock = Number(b.qty > 0) - Number(a.qty > 0);
  if (stock) return stock;
  const image = Number(Boolean(b.image)) - Number(Boolean(a.image));
  if (image) return image;
  return a.name.localeCompare(b.name);
}

function orderPool(products: GuideCard[]): GuideCard[] {
  const sorted = [...products].sort(compareGuideCards);
  const groups = new Map<string, GuideCard[]>();
  for (const product of sorted) {
    const key = product.categoryName || product.name;
    const list = groups.get(key) || [];
    list.push(product);
    groups.set(key, list);
  }
  const buckets = [...groups.values()];
  const out: GuideCard[] = [];
  let index = 0;
  let added = true;
  while (added) {
    added = false;
    for (const bucket of buckets) {
      const card = bucket[index];
      if (!card) continue;
      out.push(card);
      added = true;
    }
    index += 1;
  }
  return out;
}

function preferVisible(products: GuideCard[]): GuideCard[] {
  const imaged = products.filter((product) => product.image);
  if (!imaged.length) return products;
  const imagelessOos = products.filter((product) => product.qty <= 0 && !product.image);
  return imagelessOos.length ? [...imaged, ...imagelessOos] : imaged;
}

/** In-stock cards first, then out-of-stock. Quotas spread picks across pools; empty pools are skipped and the rest backfill up to `limit`. */
export function pickDiverseProjectCards(pools: { pick: number; products: GuideCard[] }[], limit = PROJECT_CARD_LIMIT): GuideCard[] {
  const queues = pools.map((pool) => ({ pick: pool.pick, items: orderPool(preferVisible(pool.products)) }));
  const seen = new Set<number>();
  const inStock: GuideCard[] = [];
  const take = (items: GuideCard[], pred: (card: GuideCard) => boolean): GuideCard | null => {
    const hit = items.find((card) => !seen.has(card.id) && pred(card));
    if (!hit) return null;
    seen.add(hit.id);
    return hit;
  };
  for (const queue of queues) {
    let picked = 0;
    while (picked < queue.pick && inStock.length < limit) {
      const hit = take(queue.items, (card) => card.qty > 0);
      if (!hit) break;
      inStock.push(hit);
      picked += 1;
    }
  }
  let progressed = true;
  while (inStock.length < limit && progressed) {
    progressed = false;
    for (const queue of queues) {
      if (inStock.length >= limit) break;
      const hit = take(queue.items, (card) => card.qty > 0);
      if (!hit) continue;
      inStock.push(hit);
      progressed = true;
    }
  }
  const oos: GuideCard[] = [];
  progressed = true;
  while (inStock.length + oos.length < limit && progressed) {
    progressed = false;
    for (const queue of queues) {
      if (inStock.length + oos.length >= limit) break;
      const hit = take(queue.items, () => true);
      if (!hit) continue;
      oos.push(hit);
      progressed = true;
    }
  }
  if (!oos.length && inStock.length >= limit) {
    for (const queue of queues) {
      const hit = queue.items.find((card) => card.qty <= 0 && !seen.has(card.id) && card.image);
      if (!hit) continue;
      const removed = inStock.pop();
      if (removed) seen.delete(removed.id);
      seen.add(hit.id);
      oos.push(hit);
      break;
    }
  }
  return [...inStock, ...oos].slice(0, limit);
}

function listedNames(names: Set<string> | undefined, keywords: string[]): string[] {
  return [...(names || [])]
    .filter(Boolean)
    .sort((a, b) => {
      const rank = (name: string) => {
        const hay = name.toLowerCase();
        const index = keywords.findIndex((word) => hay.includes(word));
        return index === -1 ? 99 : index;
      };
      return rank(a) - rank(b) || a.localeCompare(b);
    })
    .slice(0, 4);
}

function liveLine(language: GuideLanguage, names: string[]): string {
  if (!names.length) {
    if (language === "hi") return "इस स्टेज का सामान अभी Conmart कैटलॉग में नहीं है.";
    if (language === "hinglish") return "Is stage ka saman abhi Conmart catalog mein nahi hai.";
    return "Conmart does not currently list this stage.";
  }
  const text = names.join(", ");
  if (language === "hi") return `Conmart पर अभी ये है: ${text}.`;
  if (language === "hinglish") return `Conmart pe abhi yeh hai: ${text}.`;
  return `Conmart carries: ${text}.`;
}

function guideReply(guide: Guide, language: GuideLanguage, namesByStage: Map<string, Set<string>>): string {
  const lines = [guide.intro[language], ""];
  guide.stages.forEach((stage, index) => {
    lines.push(`${index + 1}. ${stage.title[language]}`);
    lines.push(stage.items[language]);
    lines.push(liveLine(language, listedNames(namesByStage.get(stage.id), stage.keywords)));
    lines.push("");
  });
  return lines.join("\n").trim();
}

function stageReply(guide: Guide, chip: Chip, language: GuideLanguage, names: string[]): string {
  const stages = guide.stages.filter((stage) => guide.buckets.some((bucket) => chip.bucketIds.includes(bucket.id) && bucket.stageId === stage.id));
  const lines = [chip.label, ""];
  for (const stage of stages) {
    lines.push(stage.title[language]);
    lines.push(stage.items[language]);
  }
  lines.push(liveLine(language, names));
  return lines.join("\n").trim();
}

function promptActions(guide: Guide): ProjectGuideAction[] {
  return guide.chips.map((chip) => ({ type: "prompt", label: chip.label, query: chip.query || chip.label }));
}

function viewAllAction(query: string, total: number, shown: number): ProjectGuideAction[] {
  if (total <= shown) return [];
  return [{
    type: "view_all",
    label: "View all",
    href: `/search?q=${encodeURIComponent(query)}`,
    query,
    categorySlug: null,
    total,
  }];
}

function resolveCitySlug(citySlug: string): string {
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT slug FROM cities WHERE slug = ?").get(citySlug) as { slug: string } | undefined;
  if (city) return city.slug;
  const fallback = sqlite.prepare("SELECT slug FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as { slug: string } | undefined;
  return fallback?.slug || citySlug || "lucknow";
}

function cardFromProduct(product: SearchIndexProduct): GuideCard {
  const qty = Number(product.qty) || 0;
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand || "",
    pricePaise: Number(product.pricePaise) || 0,
    comparePaise: consistentComparePaise(Number(product.pricePaise) || 0, product.mrpPaise == null ? null : Number(product.mrpPaise)),
    categoryName: product.categoryName || "",
    qty,
    image: chatAbsoluteImageUrl(product.imageUrl || product.image),
  };
}

function toHit(card: GuideCard): ProjectGuideHit {
  const photos = chatProductImages(card.id, card.image, card.image);
  const qty = Number(card.qty) || 0;
  return {
    id: card.id,
    slug: card.slug,
    title: card.name,
    brand: card.brand,
    pricePaise: card.pricePaise,
    comparePaise: card.comparePaise,
    image: photos.image,
    imageUrl: photos.imageUrl,
    inStock: qty > 0,
    qty,
  };
}

function collectPools(guide: Guide, products: SearchIndexProduct[]): Map<string, GuideCard[]> {
  const pools = new Map<string, GuideCard[]>(guide.buckets.map((bucket) => [bucket.id, []]));
  const seen = new Set<number>();
  for (const product of products) {
    if (seen.has(product.id)) continue;
    const category = (product.categoryName || "").toLowerCase();
    if (!category) continue;
    if (guide.skip?.test(category)) continue;
    const bucket = guide.buckets.find((item) => item.match.test(category));
    if (!bucket) continue;
    seen.add(product.id);
    pools.get(bucket.id)?.push(cardFromProduct(product));
  }
  return pools;
}

function namesFor(guide: Guide, pools: Map<string, GuideCard[]>, bucketIds?: string[]): Map<string, Set<string>> {
  const names = new Map<string, Set<string>>();
  for (const bucket of guide.buckets) {
    if (bucketIds && !bucketIds.includes(bucket.id)) continue;
    const set = names.get(bucket.stageId) || new Set<string>();
    for (const card of pools.get(bucket.id) || []) {
      if (card.categoryName) set.add(card.categoryName);
    }
    names.set(bucket.stageId, set);
  }
  return names;
}

function resultFor(
  guide: Guide,
  query: string,
  language: GuideLanguage,
  reply: string,
  cards: GuideCard[],
  total: number,
  markers: string[],
  minNumbered: number,
): ProjectGuideResult {
  const asked = query.trim().slice(0, 180);
  const cleaned = stripFillerWords(asked) || asked;
  const safeReply = sanitizeChatReply(reply);
  const terms = guide.terms().filter((term) => (guide.id === "kitchen" ? !ELECTRICAL_TERMS.has(term) : true));
  return {
    reply: safeReply,
    products: cards.map(toHit),
    cleanedQuery: cleaned,
    expandedTerms: terms,
    prompt: catalogSearchPrompt(),
    actions: [...promptActions(guide), ...viewAllAction(asked, total, cards.length)],
    projectContext: [
      `PROJECT GUIDE (${guide.id}, language ${language}).`,
      "Use this numbered checklist. Mention only the live Conmart categories written below.",
      "Do not invent products, stock, or prices. Do not drop stages.",
      safeReply,
    ].join("\n"),
    projectMarkers: markers,
    projectMinNumbered: minNumbered,
  };
}

export function searchProjectGuideForChat(query: string, citySlug = "lucknow", limit = PROJECT_CARD_LIMIT): ProjectGuideResult | null {
  const raw = query.trim();
  if (!raw) return null;
  const chipHit = chipIndex.get(normKey(raw));
  const guideId = chipHit?.guide.id || matchProjectGuideId(raw);
  const guide = guideId ? guideById(guideId) : undefined;
  if (!guide) return null;
  bootstrap();
  const index = getSearchIndexPayload(resolveCitySlug(citySlug));
  if (!index) return null;
  const language = detectGuideLanguage(raw);
  const pools = collectPools(guide, index.products);
  if (chipHit) {
    const chip = chipHit.chip;
    const selected = pickDiverseProjectCards(
      chip.bucketIds.map((id) => ({
        pick: Math.max(guide.buckets.find((bucket) => bucket.id === id)?.pick || 1, 4),
        products: pools.get(id) || [],
      })),
      limit,
    );
    const names = namesFor(guide, pools, chip.bucketIds);
    const flatNames = [...names.values()].flatMap((set) => [...set]);
    const stage = guide.stages.find((item) => names.has(item.id));
    const total = chip.bucketIds.reduce((sum, id) => sum + (pools.get(id)?.length || 0), 0);
    return resultFor(
      guide,
      chip.query || chip.label,
      language,
      stageReply(guide, chip, language, listedNames(new Set(flatNames), stage?.keywords || [])),
      selected,
      total,
      [chip.label, stage?.title[language] || "", "Conmart"],
      0,
    );
  }
  const selected = pickDiverseProjectCards(
    guide.buckets.map((bucket) => ({ pick: bucket.pick, products: pools.get(bucket.id) || [] })),
    limit,
  );
  const names = namesFor(guide, pools);
  const total = guide.buckets.reduce((sum, bucket) => sum + (pools.get(bucket.id)?.length || 0), 0);
  return resultFor(
    guide,
    raw,
    language,
    guideReply(guide, language, names),
    selected,
    total,
    guide.stages.map((stage) => stage.title[language]),
    guide.stages.length,
  );
}
