export class OpsError extends Error {
  code: string;

  constructor(code: string) {
    super(code);
    this.name = "OpsError";
    this.code = code;
  }
}

export function opsErrorText(code: string | undefined): string {
  switch (code) {
    case "bad_pin":
      return "PIN galat hai.";
    case "locked":
      return "Bahut galat koshish. 15 minute baad try karo.";
    case "inactive":
      return "Yeh staff ID band hai.";
    case "no_warehouse":
      return "Is ID par koi warehouse nahi hai.";
    case "rate":
      return "Thodi der ruk ke try karo.";
    case "not_allowed":
      return "Yeh kaam aapke role mein nahi hai.";
    case "warehouse":
      return "Yeh doosre warehouse ka record hai.";
    case "status":
      return "Yeh GRN ab change nahi ho sakta.";
    case "empty":
      return "Pehle ek line add karo.";
    case "qty":
      return "Quantity number mein daalo.";
    case "supplier":
      return "Supplier chuno, aur PO usi supplier ka ho.";
    case "location":
      return "Location is warehouse ki nahi hai.";
    case "reason":
      return "Reject ka reason likho.";
    case "scan":
      return "Barcode nahi mila.";
    case "missing":
      return "Record nahi mila.";
    case "photo":
      return "Photo JPG, PNG ya WEBP honi chahiye, 4 MB se chhoti.";
    case "idle":
      return "Screen band thi. Dubara PIN daalo.";
    case "code_taken":
      return "Yeh code pehle se hai.";
    case "pin_mismatch":
      return "Dono PIN same nahi hain.";
    case "pin_format":
      return "PIN 4 se 6 digit ka hona chahiye.";
    case "last_manager":
      return "Aakhri manager ko hata nahi sakte.";
    case "self":
      return "Apna ID band nahi kar sakte.";
    case "name":
      return "Naam likho.";
    case "code":
      return "Code 2 se 16 letters, numbers, ya dash.";
    case "city":
      return "City chuno.";
    case "no_store":
      return "Is warehouse se koi store linked nahi hai. Manager admin mein store link kare.";
    case "store_taken":
      return "Yeh store pehle se doosre warehouse se linked hai.";
    case "no_orders":
      return "Pehle kam se kam ek order chuno.";
    case "order_status":
      return "Yeh order ab is step ke liye ready nahi hai.";
    case "unpaid":
      return "Online payment abhi pending hai. Paid hone ke baad pick karo.";
    case "bin":
      return "Yeh bin is warehouse mein nahi mila.";
    case "bin_stock":
      return "Is bin mein itna stock system mein nahi hai. Doosra bin scan karo ya short mark karo.";
    case "product_mismatch":
      return "Galat item scan hua. Sahi item uthao.";
    case "scan_needed":
      return "Pehle bin aur item scan karo, ya haath se confirm tick karo.";
    case "short_reason":
      return "Short ka reason chuno.";
    case "not_picked":
      return "Sab lines pick ya short honi chahiye.";
    case "nothing_picked":
      return "Is order mein kuch bhi pick nahi hua. Supervisor se baat karo.";
    case "short_ack":
      return "Short items dekh ke tick karo.";
    case "weight":
      return "Weight kg mein sahi daalo.";
    case "driver":
      return "Driver ka naam likho.";
    case "phone":
      return "Phone 10 digit ka daalo.";
    case "vehicle":
      return "Gaadi number sahi daalo.";
    case "same_warehouse":
      return "Doosra warehouse chuno.";
    case "available":
      return "Itna stock free nahi hai (kuch orders ke liye reserved hai).";
    case "variance_reason":
      return "Kam maal aaya hai to reason likho.";
    case "negative":
      return "Stock kam pad raha hai. Location check karo.";
    case "GRN_SKU_NOT_ON_PO":
      return "Yeh SKU is PO par nahi hai.";
    case "GRN_OVER_RECEIPT":
      return "PO se zyada maal receive nahi ho sakta.";
    case "GRN_PO_REQUIRED":
      return "GRN ke liye PO chahiye.";
    case "GRN_APPROVER_IS_RECEIVER":
      return "Approve karne wala receiver se alag hona chahiye.";
    case "CYCLE_COUNT_STALE":
      return "Count ke baad stock move hua. Phir se count karo.";
    case "BIN_HOLDS_STOCK":
      return "Bin mein stock hai. Pehle stock hatao.";
    case "BIN_OPEN_PICKS":
      return "Bin par open pick hai.";
    case "SHORT_PICK_HOLD":
      return "Short pick: order hold par hai. Pack ya dispatch nahi hoga.";
    default:
      return code ? "Kuch gadbad hai. Phir try karo." : "";
  }
}
