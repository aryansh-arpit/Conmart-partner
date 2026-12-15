/**
 * Hindi / Hinglish words the shop search should treat as the same material.
 * Add a group to extend it: `aliases` are what people type, `targets` are extra catalog words.
 * A search joins a group when it matches an alias (exact, or a prefix of at least 3 letters).
 */
export type SearchSynonymGroup = {
  aliases: string[];
  targets: string[];
};

export const searchSynonymGroups: SearchSynonymGroup[] = [
  { aliases: ["sariya", "saria", "sariye", "tmt"], targets: ["tmt", "steel bar", "rebar"] },
  { aliases: ["cement", "siment"], targets: ["cement"] },
  { aliases: ["balu", "baalu"], targets: ["sand"] },
  { aliases: ["gitti", "gitty"], targets: ["aggregate", "stone chips"] },
  { aliases: ["eent", "int"], targets: ["brick"] },
  { aliases: ["rang"], targets: ["paint", "emulsion"] },
  { aliases: ["nal", "tonti"], targets: ["tap", "faucet", "pipe", "cpvc", "plumbing"] },
  { aliases: ["pipe", "paip"], targets: ["pipe"] },
  { aliases: ["taar", "wire"], targets: ["wire", "cable"] },
  { aliases: ["switch"], targets: ["switch"] },
  { aliases: ["tile", "tiles"], targets: ["tile"] },
  { aliases: ["darwaza"], targets: ["door"] },
  { aliases: ["chaukhat"], targets: ["door frame", "frame"] },
  { aliases: ["jangla", "grill"], targets: ["grill"] },
  { aliases: ["putty", "patti"], targets: ["putty"] },
  { aliases: ["waterproofing"], targets: ["waterproof", "waterproofing"] },
  { aliases: ["plywood", "ply"], targets: ["plywood", "ply"] },
  { aliases: ["sanitary", "commode", "seat"], targets: ["sanitary", "commode", "seat"] },
  { aliases: ["geyser"], targets: ["geyser", "water heater"] },
  { aliases: ["fan", "pankha"], targets: ["fan"] },
  { aliases: ["bulb", "light"], targets: ["bulb", "light", "led"] },
];
