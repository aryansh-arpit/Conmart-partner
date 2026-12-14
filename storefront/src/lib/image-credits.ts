export const LICENCE_URLS = {
  "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0",
  "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0",
} as const;

export type LicenceName = keyof typeof LICENCE_URLS;

export type ImageCredit = {
  usedFor: string;
  filePage: string;
  author: string;
  licence: LicenceName;
};

export const WIKIMEDIA_COMMONS_URL = "https://commons.wikimedia.org/";

export const IMAGE_CREDITS: ImageCredit[] = [
  {
    usedFor: "Epoxy Adhesives, Fevicol Adhesives, General Purpose Sealants, Solvent Cement, Waterproofing Coatings",
    filePage: "https://commons.wikimedia.org/wiki/File:Caulking.jpg",
    author: "Achim Hering",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "Instant Super Glues",
    filePage: "https://commons.wikimedia.org/wiki/File:Super_super_Glue_(3329303296).jpg",
    author: "Ben Sale from Stevenage, UK",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Bulbs and Battens",
    filePage: "https://commons.wikimedia.org/wiki/File:LED_bulb_800_Lm_Soft_white_2024.agr.jpg",
    author: "ArnoldReinhold",
    licence: "CC BY 4.0",
  },
  {
    usedFor: "Conduits and Boxes",
    filePage: "https://commons.wikimedia.org/wiki/File:Conduit_junction_boxes.jpg",
    author: "Achim Hering",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "MCB and DB",
    filePage: "https://commons.wikimedia.org/wiki/File:Newfoundland_and_Nova_Scotia_2011_(5877523160).jpg",
    author: "Jeremy T. Hetzel from Boston, USA",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Screws and Bolts",
    filePage: "https://commons.wikimedia.org/wiki/File:BOLT_SCREW_UBT_199.JPG",
    author: "Tomasz Sienicki",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "Interior Paints",
    filePage: "https://commons.wikimedia.org/wiki/File:Paint_pots_(154162207).jpg",
    author: "Gideon from Paris, France",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Painting Tools",
    filePage: "https://commons.wikimedia.org/wiki/File:Paint-roller_(23956075297).jpg",
    author: "r. nial bradshaw",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Primers",
    filePage: "https://commons.wikimedia.org/wiki/File:Soy_Paints_(10481842653).jpg",
    author: "United Soybean Board",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Sandpaper",
    filePage: "https://commons.wikimedia.org/wiki/File:Glass_Paper.jpg",
    author: "Luke Milburn",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Thinners and Solvents",
    filePage: "https://commons.wikimedia.org/wiki/File:Dihydrolevoglucosenon_(Cyrene)_(Schott_bottle).jpg",
    author: "Johannes Schneider",
    licence: "CC BY 4.0",
  },
  {
    usedFor: "Brass and GI Fittings, CPVC Fittings",
    filePage: "https://commons.wikimedia.org/wiki/File:PexMall-Brass-Crimp-Fittings-For-PEX.jpg",
    author: "Plumberapple",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "Cisterns and Flush",
    filePage: "https://commons.wikimedia.org/wiki/File:Inside_the_Nano_Membrane_Toilet_with_bowl_in_mid-rotation_of_%22flushing%22_mechanism_(no_water_used)_(13359243235).jpg",
    author: "SuSanA Secretariat",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "PVC Pipes and Fittings, SWR Drainage",
    filePage: "https://commons.wikimedia.org/wiki/File:PVC_nonpressure.jpg",
    author: "Стрелец Игорь",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "Pipe Accessories",
    filePage: "https://commons.wikimedia.org/wiki/File:Ta%C5%9Bma_uszczelniaj%C4%85ca_teflonowa_-_DSC05192_v2.jpg",
    author: "Pece",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "Showers",
    filePage: "https://commons.wikimedia.org/wiki/File:Chrome_(3004182709).jpg",
    author: "John Loo from Sunnyvale, USA",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Valves and Diverters",
    filePage: "https://commons.wikimedia.org/wiki/File:Alloy_valves.JPG",
    author: "Heather Smith",
    licence: "CC BY 3.0",
  },
  {
    usedFor: "Water Storage Tanks",
    filePage: "https://commons.wikimedia.org/wiki/File:Fire-fighting-facility_node-6019926278.jpg",
    author: "bluggyhal",
    licence: "CC BY 2.0",
  },
  {
    usedFor: "Doors and Beading",
    filePage: "https://commons.wikimedia.org/wiki/File:Nikole_Pasica_4_in_Novi_Sad_(2).jpg",
    author: "Tournasol7",
    licence: "CC BY 4.0",
  },
  {
    usedFor: "Crack Fill Compounds",
    filePage: "https://commons.wikimedia.org/wiki/File:Applying_drywall_joint_compound_(5891937812).jpg",
    author: "Georgia National Guard from United States",
    licence: "CC BY 2.0",
  },
];

export function commonsFileLabel(filePage: string): string {
  const slug = filePage.split("/").pop() || "File page";
  const file = slug.replace(/^File:/, "");
  try {
    return decodeURIComponent(file).replaceAll("_", " ");
  } catch {
    return file.replaceAll("_", " ");
  }
}
