import { t, type Lang, type MessageKey } from "./i18n";

/** Hinglish copy from the hooter PR. Display uses the shared dictionary. */
export const HOOTER_TEXT = {
  locked: "Hooter band hai",
  muted: "Hooter mute hai",
  sounding: "Hooter chal raha hai",
  ready: "Hooter taiyaar hai",
  unlock: "Hooter chalu karein",
  on: "Hooter on",
  off: "Hooter off",
  mute: "Mute",
  unmute: "Unmute",
  test: "Test",
  notice: "Notice on",
  menu: "Aur",
  newOrder: "Naya order aaya",
  newJob: "Naya job assign hua",
  item: "item",
  offer: "Offer",
  open: "Order kholo",
  stop: "Awaaz band karein",
  ack: "Theek hai",
  more: "aur order",
  testTag: "TEST",
  titleOrder: "Naya order · Hooter",
  titleJob: "Naya job · Rider",
  noticeOrder: "Naya order aaya",
  noticeJob: "Naya delivery job",
  noticeBody: "Hooter baj raha hai. App kholo.",
  cancelled: "Order cancel ho gaya",
} as const;

const HOOTER_KEYS: Record<keyof typeof HOOTER_TEXT, MessageKey> = {
  locked: "hooter_locked",
  muted: "hooter_muted",
  sounding: "hooter_sounding",
  ready: "hooter_ready",
  unlock: "hooter_unlock",
  on: "hooter_on",
  off: "hooter_off",
  mute: "hooter_mute",
  unmute: "hooter_unmute",
  test: "hooter_test",
  notice: "hooter_notice",
  menu: "hooter_menu",
  newOrder: "hooter_new_order",
  newJob: "hooter_new_job",
  item: "hooter_item",
  offer: "hooter_offer",
  open: "hooter_open",
  stop: "hooter_stop",
  ack: "hooter_ack",
  more: "hooter_more",
  testTag: "hooter_test_tag",
  titleOrder: "hooter_title_order",
  titleJob: "hooter_title_job",
  noticeOrder: "hooter_notice_order",
  noticeJob: "hooter_notice_job",
  noticeBody: "hooter_notice_body",
  cancelled: "hooter_cancelled",
};

export function hooterCopy(lang: Lang): Record<keyof typeof HOOTER_TEXT, string> {
  const out = {} as Record<keyof typeof HOOTER_TEXT, string>;
  for (const key of Object.keys(HOOTER_KEYS) as (keyof typeof HOOTER_TEXT)[]) {
    out[key] = t(lang, HOOTER_KEYS[key]);
  }
  return out;
}
