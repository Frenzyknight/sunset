export type Sky = {
  top: string;
  mid: string;
  horizon: string;
  sun: string;
  cloud: string;
  ink: string;
  /** Sun centre as a fraction of viewport height. Horizon sits at 0.66. */
  sunY: number;
  stars: number;
};

export type Chapter = {
  id: string;
  kind: "intro" | "color" | "outro";
  index?: string;
  name: string;
  alias: string;
  hex: string;
  time: string;
  fact: string;
  /** The narration line. Shown on screen and read aloud. */
  line: string;
  sky: Sky;
};

export const NARRATOR = "Gaurav";

export const CHAPTERS: Chapter[] = [
  {
    id: "intro",
    kind: "intro",
    name: "Sunset",
    alias: "A field guide",
    hex: "#F6DCB0",
    time: "18:05",
    fact: "Five colours · one evening",
    line: "Every evening, the sky tells the same story. Here are its colours.",
    sky: {
      top: "#8fb8e0",
      mid: "#f3d7ae",
      horizon: "#ffd08a",
      sun: "#fff8ea",
      cloud: "#ffffff",
      ink: "#2a1608",
      sunY: 0.3,
      stars: 0,
    },
  },
  {
    id: "gold",
    kind: "color",
    index: "01",
    name: "Gold",
    alias: "Golden hour",
    hex: "#F7B548",
    time: "18:14",
    fact: "Sun ≈ 6° above horizon",
    line: "Gold. The golden hour: low sun, long shadows, light like honey.",
    sky: {
      top: "#efc06c",
      mid: "#f6a63e",
      horizon: "#ffd47c",
      sun: "#fff0bf",
      cloud: "#ffe2a6",
      ink: "#2b1405",
      sunY: 0.42,
      stars: 0,
    },
  },
  {
    id: "tangerine",
    kind: "color",
    index: "02",
    name: "Tangerine",
    alias: "Rayleigh scattering",
    hex: "#F2793A",
    time: "18:26",
    fact: "Blue light scatters away",
    line: "Tangerine. Sunlight crosses more air, and the blues scatter away.",
    sky: {
      top: "#e2683a",
      mid: "#f3923a",
      horizon: "#ffbf5c",
      sun: "#ffe1a0",
      cloud: "#ffb06a",
      ink: "#2a0e03",
      sunY: 0.52,
      stars: 0,
    },
  },
  {
    id: "crimson",
    kind: "color",
    index: "03",
    name: "Crimson",
    alias: "Long wavelengths",
    hex: "#C42F35",
    time: "18:37",
    fact: "λ ≈ 620–750 nm",
    line: "Crimson. Only the longest red waves make it through. Dust and haze make it deeper.",
    sky: {
      top: "#5e1430",
      mid: "#bb2d33",
      horizon: "#f06838",
      sun: "#ffad78",
      cloud: "#ff7658",
      ink: "#fff1e6",
      sunY: 0.6,
      stars: 0.05,
    },
  },
  {
    id: "rose",
    kind: "color",
    index: "04",
    name: "Rose",
    alias: "Afterglow",
    hex: "#E68AAE",
    time: "18:48",
    fact: "Sun just below horizon",
    line: "Rose. The sun has set, but high clouds still catch its light and blush.",
    sky: {
      top: "#3f2758",
      mid: "#c25a8a",
      horizon: "#f5a29e",
      sun: "#ffc4b4",
      cloud: "#ff9cc2",
      ink: "#fff0f4",
      sunY: 0.69,
      stars: 0.15,
    },
  },
  {
    id: "violet",
    kind: "color",
    index: "05",
    name: "Violet",
    alias: "Civil twilight",
    hex: "#7B4FB0",
    time: "18:59",
    fact: "Sun 0–6° below horizon",
    line: "Violet. The last red light meets the blue of night.",
    sky: {
      top: "#1b1846",
      mid: "#56398a",
      horizon: "#b06aa6",
      sun: "#e49ac0",
      cloud: "#c38ad8",
      ink: "#f4ecff",
      sunY: 0.78,
      stars: 0.5,
    },
  },
  {
    id: "outro",
    kind: "outro",
    name: "Blue hour",
    alias: "Fin",
    hex: "#2A4A9A",
    time: "19:12",
    fact: "Sun 4–8° below horizon",
    line: "And then, blue hour. Look up tonight.",
    sky: {
      top: "#060a22",
      mid: "#13286a",
      horizon: "#3b5aa6",
      sun: "#6f86c9",
      cloud: "#34478a",
      ink: "#e8eeff",
      sunY: 0.92,
      stars: 1,
    },
  },
];

export const VOICE_IDS = CHAPTERS.map((c) => c.id);
