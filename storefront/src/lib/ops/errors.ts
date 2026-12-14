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
    default:
      return code ? "Kuch gadbad hai. Phir try karo." : "";
  }
}
