import type { LangMessages } from "../api-errors";

export const BATCH3_MESSAGES: Record<string, LangMessages> = {
  GRN_SKU_NOT_ON_PO: {
    en: "That SKU is not on this purchase order.",
    hi: "यह SKU इस खरीद आदेश पर नहीं है।",
    hinglish: "Yeh SKU is purchase order par nahi hai.",
  },
  GRN_OVER_RECEIPT: {
    en: "Received quantity cannot be more than the purchase order.",
    hi: "प्राप्त मात्रा खरीद आदेश से अधिक नहीं हो सकती।",
    hinglish: "Received quantity purchase order se zyada nahi ho sakti.",
  },
  GRN_PO_REQUIRED: {
    en: "A purchase order is required for this receipt.",
    hi: "इस रसीद के लिए खरीद आदेश ज़रूरी है।",
    hinglish: "Is receipt ke liye purchase order zaroori hai.",
  },
  GRN_APPROVER_IS_RECEIVER: {
    en: "The approver must be different from the receiver.",
    hi: "स्वीकर्ता और प्राप्तकर्ता अलग होने चाहिए।",
    hinglish: "Approver aur receiver alag hone chahiye.",
  },
  CYCLE_COUNT_STALE: {
    en: "Stock moved after this count started. Count again.",
    hi: "गिनती शुरू होने के बाद स्टॉक बदल गया। फिर से गिनें।",
    hinglish: "Count shuru hone ke baad stock move ho gaya. Phir se count karo.",
  },
  BIN_HOLDS_STOCK: {
    en: "This bin still holds stock.",
    hi: "इस बिन में अभी स्टॉक है।",
    hinglish: "Is bin mein abhi stock hai.",
  },
  BIN_OPEN_PICKS: {
    en: "This bin still has open picks.",
    hi: "इस बिन पर अभी खुली पिक है।",
    hinglish: "Is bin par abhi open pick hai.",
  },
  SHORT_PICK_HOLD: {
    en: "This order is on hold because an item was short. It cannot be packed or dispatched short.",
    hi: "एक आइटम कम होने से यह ऑर्डर होल्ड पर है। कम मात्रा में पैक या डिस्पैच नहीं होगा।",
    hinglish: "Item short hone se yeh order hold par hai. Short pack ya dispatch nahi hoga.",
  },
  CANCEL_NOT_ALLOWED: {
    en: "This order can no longer be cancelled.",
    hi: "यह ऑर्डर अब रद्द नहीं किया जा सकता।",
    hinglish: "Yeh order ab cancel nahi ho sakta.",
  },
  RETURN_NOT_READY: {
    en: "This order is not ready for a warehouse return.",
    hi: "यह ऑर्डर वेयरहाउस रिटर्न के लिए तैयार नहीं है।",
    hinglish: "Yeh order warehouse return ke liye ready nahi hai.",
  },
  RETURN_QC_QTY: {
    en: "QC quantities must add up to the received quantity.",
    hi: "QC मात्रा प्राप्त मात्रा के बराबर होनी चाहिए।",
    hinglish: "QC quantity received quantity ke barabar honi chahiye.",
  },
};
