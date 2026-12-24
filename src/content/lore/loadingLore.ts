// src/content/lore/loadingLore.ts
// What the loading screen tells you about Eladoria while the world loads:
// its places, its people and its ways — nothing of what the story holds.

export interface LoreCard {
  title: string;
  text: string;
}

export const LOADING_LORE: LoreCard[] = [
  { title: "Eladoria", text: "From the fertile western coasts to the mountains in the east, the green realm is ruled from the palace in Kushtar." },
  { title: "The Holy Za", text: "Long ago a green stone fell from the sky. Every child in Eladoria knows its name. Nobody alive has seen it." },
  { title: "Kushtar", text: "The capital stands on its plateau behind a moat and a wall twenty-four metres high. Its royal palace and its great library are the largest buildings in the realm." },
  { title: "Splifford", text: "A river town far down the water from the capital, where barges load fish and Haze, and nobody asks too many questions." },
  { title: "Ganjagrad", text: "At the foot of the eastern mountains, its university has trained Eladoria's inventors and engineers for generations." },
  { title: "Dankonia", text: "A town of parks, gardens and still water. Its bathhouses are said to mend sore bones and tired hearts alike." },
  { title: "Blazington", text: "Home of the Blaze Fest — a week of music, lanterns and smoke that the whole realm travels to see." },
  { title: "Hashenza", text: "Where the great river ends, past the Long Lake, a city stands on a hundred islands with canals for streets — reached by one long causeway from the shore." },
  { title: "The Sleeping Giant", text: "West of the river lies a mountain shaped like a man asleep on his back. Few who climb him reach his chest." },
  { title: "The plugs", text: "Every city has its plugs, working the roads outside the walls. Owe one money and he will find you." },
  { title: "The wilds", text: "Couchers roam in gangs, kushers hit hard, hazers walk alone — and a mogger never comes by himself." },
  { title: "The villages", text: "Between the cities lie little villages round their wells — Budbrook, Haze Hollow, Hashbury and many more — each with a garden of its own." },
  { title: "The Dealers", text: "No shop sells the buds — the dealers do, quiet men in every place's corners. Heals, refills, boosts, and a cure for whatever holds you." },
  { title: "The Stoners Hall", text: "Every town keeps one. Finish the day's and the week's challenges, and its keeper has a chest waiting for you." },
  { title: "Weapons", text: "A blade grows with the hand that swings it: the more you fight with one, the harder it hits." },
];
