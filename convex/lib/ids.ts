const ADJ = [
  "quiet",
  "amber",
  "hollow",
  "velvet",
  "cobalt",
  "silent",
  "rust",
  "pale",
  "north",
  "ember",
  "ash",
  "onyx",
  "drift",
  "lucid",
  "crypt",
  "sable",
  "wren",
  "dusk",
  "flint",
  "moss",
];
const NOUN = [
  "otter",
  "falcon",
  "moth",
  "raven",
  "heron",
  "lynx",
  "viper",
  "kestrel",
  "ibex",
  "crane",
  "wolf",
  "seal",
  "finch",
  "jackal",
  "stork",
  "badger",
  "gecko",
  "pike",
  "coyote",
  "tern",
];

export function generateHandle(randInt: (n: number) => number): string {
  const a = ADJ[randInt(ADJ.length)];
  const n = NOUN[randInt(NOUN.length)];
  const d = String(randInt(9000) + 1000);
  return `${a}-${n}-${d}`;
}

export function avatarSeed(randHex: (bytes: number) => string): string {
  return randHex(8);
}
