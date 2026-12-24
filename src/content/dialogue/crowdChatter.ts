// src/content/dialogue/crowdChatter.ts
// What the people in the streets and on the roads say when Clipper stops one: every kind of passer-by (one look, one kind) has its
// own personality and its own things to go on about — and what they say depends on where they are (the capital, a town, a village,
// Splifford, Hashenza, out on the road) and what they were doing when he stopped them (walking somewhere, standing about, chatting
// with someone, travelling). None of it is the story's: the story's people keep their own conversations.
// buildCrowdChat makes a fresh little conversation each time (GameScreen registers it as a dialogue tree for the moment).

import type { DialogueChoice, DialogueNode, DialogueTree } from "../../types";

export type CrowdActivity = "walking" | "travelling" | "chatting" | "standing";

/** Where a passer-by is: the kind of place, and its name. */
export interface CrowdPlace {
  kind: "capital" | "town" | "splifford" | "hashenza" | "village" | "road";
  name: string;
  /** For a town: which one. */
  townId?: "blazington" | "blazeberg" | "ganjagrad" | "dankonia";
}

interface Personality {
  /** How they open, by what they were doing. */
  openers: Record<CrowdActivity, string[]>;
  /** How they put what's said about the place they're in (`fact`: the place's own news). */
  aboutPlace: (fact: string, place: CrowdPlace) => string;
  /** Their own hobby horses — each a few lines they'll go on with, if he lets them. */
  topics: string[][];
  /** How they let him go. */
  goodbyes: string[];
}

/** What's going on in each place — what anyone there might mention. */
function placeFacts(place: CrowdPlace): string[] {
  switch (place.kind) {
    case "capital":
      return [
        "Kushtar's guards have doubled since spring. Royal knights on every corner, eyeing everyone like they owe the crown money.",
        "The market by the plaza had fresh buds in this morning — gone in an hour. The palace kitchens bought half.",
        "They say King Doobie hasn't left the palace in weeks. Just the knights coming and going.",
        "The Coffeeshop by the plaza is the only place in the capital you can sit down without someone selling you something.",
      ];
    case "town":
      return {
        blazington: ["Blazington's festival never really ends, it just takes a nap in the afternoon heat.", "Dry as a bone here. You could light a pipe off the cobbles at noon."],
        blazeberg: ["Blazeberg's festival never really ends, it just takes a nap in the afternoon heat.", "Dry as a bone here. You could light a pipe off the cobbles at noon."],
        ganjagrad: [
          "Ganjagrad's inventors had another workshop go up in smoke. Third this winter. They called it 'progress'.",
          "Snow on the roofs, snow in the boots, snow in the soup. Ganjagrad's the coldest place to be clever in.",
        ],
        dankonia: [
          "Dankonia's lake heals what ails you, they say. My uncle swam in it and came out with a cold.",
          "The healers here are good, but the mist gets into everything. Even my socks feel damp, and I'm not wearing any.",
        ],
      }[place.townId ?? "blazington"];
    case "splifford":
      return [
        "Splifford's harbour has been quiet since the river rose. Fewer boats, more frogs.",
        "The old watchtower on the west road's been empty for years. Folk say they still see a lamp in it some nights.",
      ];
    case "hashenza":
      return ["Hashenza's canals smell of salt and spice. Mostly spice. Some days mostly salt.", "The sailors here keep to themselves. And to the water. And to the taverns, if I'm honest."];
    case "village":
      return [
        `${place.name}'s a small place. Everyone knows everyone — mostly what they had for breakfast.`,
        `The church bell in ${place.name} rings at all the wrong hours. Nobody's had the heart to tell the bell-ringer.`,
        `There's a dealer in the corner of ${place.name}, if you're hurting. Doesn't say much. Doesn't need to.`,
      ];
    case "road":
      return [
        "The roads aren't safe past dusk. King's archers in the woods — never more than one, and one's plenty.",
        "Saw a Stoner out by the ruins. Blue as a bruise, grinning like it knew my name.",
        "Mutants have been coming down from the hills. Big ones. If the ground shakes, run.",
      ];
  }
}

const PEOPLE: Record<string, Personality> = {
  // The city's loud man: opinions on everything, a bad back, and nobody listening.
  men: {
    openers: {
      walking: ["Make it quick, I'm late — I'm always late. Ask anyone.", "Walking and talking, friend. Keep up."],
      travelling: ["Ugh. Another road, another blister. What d'you want?", "You going my way? Doesn't matter. Nobody's going my way."],
      chatting: ["Oi, we were in the middle of something. Well — HE was. I was listening. Barely.", "Can't you see I'm busy telling him he's wrong?"],
      standing: ["What? I'm not loitering. I'm standing with purpose.", "You want something, or you just like standing near people?"],
    },
    aboutPlace: (fact) => `${fact} Not that anyone asks me. Nobody ever asks me.`,
    topics: [
      ["My back's been out since the harvest festival. Lifted a barrel. Barrel was empty. Still went out.", "The healer said rest it. REST it! Who's going to carry the barrels, then? The barrels?"],
      ["Taxes are up again. Up! They'll be taxing the air next. 'One coin per breath, by order of the crown.'", "And what do we get for it? Knights. More knights. You can't eat a knight."],
      ["I could've been a knight, you know. Had the jaw for it. Look at this jaw.", "Didn't have the knees, though. Or the sword. Or the… listen, I had the jaw."],
    ],
    goodbyes: ["Right. Off you go, then.", "Good talk. Mostly me talking. Best kind."],
  },
  // The village gossip: knows everyone's business, and wants yours.
  peasantgirl: {
    openers: {
      walking: ["Oh! Hello! Walk with me — you'll never guess what I just heard.", "Hi! Sorry, I'm in a hurry, but not too much of a hurry for you!"],
      travelling: ["A traveller! Ooh, where've you been? No — let me guess. Somewhere with stories.", "You look like you've walked far. Your boots say so. Boots never lie."],
      chatting: ["Shh! — oh, it's you. We were talking about… nobody. Nobody at all.", "Oh, join us! We were just saying the most terrible things about the miller."],
      standing: ["Hello, stranger! Well, you won't be a stranger for long. I know everybody.", "You've got that look — the 'I need to know something' look. Ask me. Go on."],
    },
    aboutPlace: (fact) => `Have you heard? ${fact} You didn't hear it from me!`,
    topics: [
      [
        "The miller's son is sweet on the blacksmith's daughter. Everyone knows. Except the blacksmith.",
        "And the blacksmith's very big. With very big hammers. I'm worried for him. Mostly I'm excited.",
      ],
      ["Did you know there's a knight who can grow wings of fire? My cousin's friend saw him. Well, she saw smoke.", "Smoke means fire, doesn't it? And fire means wings! That's how it works."],
      ["I'm going to marry a prince. Or a pirate from Hashenza. Whoever asks first.", "Nobody's asked yet. But it's early. It's only been… well. It's early."],
    ],
    goodbyes: ["Bye! Come back with gossip!", "Ooh, I can't wait to tell everyone I met you!"],
  },
  // The proper lady: manners, the crown, and the decline of everything.
  women: {
    openers: {
      walking: ["Do mind the puddle. And your manners. Yes?", "I'm on my way to tea. You may walk alongside. Briefly."],
      travelling: ["The road is no place for a lady. And yet here I am, so let us be civil.", "Good day. One does hope you've washed."],
      chatting: ["We were having a private conversation. But I suppose you may interrupt — once.", "Oh. Yes. Hello. We were discussing standards. Their decline, mostly."],
      standing: ["Can I help you? You've a look about you. Unsettling, but not unhandsome.", "Good day. I was simply admiring the… well, there's nothing to admire. I was waiting."],
    },
    aboutPlace: (fact) => `${fact} In my day, things were done properly.`,
    topics: [
      ["Young people today. No hats. No bows. They simply say 'hey'. HEY! As if one were a horse.", "When I was a girl, one curtsied to the baker. And the baker curtsied back. That was a society."],
      ["The crown keeps a fine table, I'm told. Not that I'm invited. Not yet. I've been practising my soup spoon.", "There are four spoons, you know. For soup alone. It's a test of character."],
      ["My husband says I worry too much. My husband wears the same shirt three days running.", "One worries because one must. Somebody in that house has to."],
    ],
    goodbyes: ["Good day to you. Do stand up straight.", "Off you go. And do something about that hair."],
  },
  // The old farmer: slow, superstitious, and full of the old days.
  villagerMan: {
    openers: {
      walking: ["Eh? Speak up, lad. The wind's in my good ear.", "Walkin' to the fields. Been walkin' to the fields fifty years. They've not moved yet."],
      travelling: ["Long road, this. Longer every year, I'd swear.", "You're a long way from anywhere, son. So am I. Always have been."],
      chatting: ["We was just sayin' — it'll rain. It always rains when my knee says so.", "Hmm? Oh, come here, come here. We was talkin' about the old days."],
      standing: ["Mornin'. Or afternoon. Can't tell anymore. Cows can, though.", "Don't mind me. Just standin'. Good for the bones, standin'."],
    },
    aboutPlace: (fact) => `${fact} Mind, it were different in my day.`,
    topics: [
      ["My grandad used to say the Sleeping Giant'll wake one day. Roll over, crush half the north.", "I'm not sayin' I believe it. I'm sayin' I don't build nothin' north of the river."],
      ["Good soil this year. Bad rain, though. Too much, then none. The sky's gone daft.", "Back when I were young, the sky knew what it were doin'."],
      ["Never trust a goat with a straight face. Learned that the hard way.", "Lost a hat. And a fence. And a summer. Never again."],
    ],
    goodbyes: ["Mind how you go, son.", "Off with you. And don't stand under no trees in a storm."],
  },
  // The village mother: warm, worried, and certain you haven't eaten.
  villagerWoman: {
    openers: {
      walking: ["Oh, love, you look starved. Walk with me — I've bread in the basket.", "Hello, dear! Mind the step. Mind everything, really."],
      travelling: ["On the road? On your own? Oh, I don't like it. I don't like it at all.", "You look tired, sweetheart. Have you slept? You haven't slept."],
      chatting: ["Oh, hello, love — we were just talking about you. Not you. People like you. Hungry people.", "Come in, come in, there's room in the conversation for one more."],
      standing: ["Hello, dear. Have you eaten today? Be honest.", "There you are! I don't know you, but I feel like I've been waiting."],
    },
    aboutPlace: (fact) => `${fact} It worries me, it does.`,
    topics: [
      ["My little ones want to be knights now. Swinging sticks at the chickens all day.", "The chickens are winning, mind. Proud of them, I am. The children, I mean. Mostly."],
      ["There are mutants on the roads now. Big as barns! You keep your sword sharp, love.", "And eat something. Can't fight a mutant on an empty stomach."],
      ["I bake on Tuesdays. Everyone knows. So on Tuesdays the whole village is very, very friendly.", "The rest of the week they forget my name. But Tuesdays! Tuesdays I'm a queen."],
    ],
    goodbyes: ["Look after yourself, love. And eat!", "Off you go, sweetheart. Wrap up warm."],
  },
  // The young farmhand: dreams of adventure, worships anyone with a sword.
  farmhand: {
    openers: {
      walking: ["Whoa — is that a real sword? Can I walk with you? Just a bit?", "Hi! Sorry! I'm meant to be fetching water. The water can wait!"],
      travelling: ["You're an adventurer, aren't you? I can tell! You've got adventure all over you!", "Where are you headed? Somewhere dangerous? Can I come? I can't. But can I?"],
      chatting: ["— and then he hit it with a sword! Oh! Hi! Are you the one with the sword?", "We were talking about knights. Are you a knight? Say you're a knight."],
      standing: ["I'm guarding the fence. Nobody's attacked it yet. Because I'm guarding it.", "Hi! Have you ever fought a mutant? How big was it? Bigger than a cow?"],
    },
    aboutPlace: (fact) => `${fact} Isn't that EXCITING?`,
    topics: [
      ["One day I'm going to go to the Lost Haze Ruins. Find treasure. Fight a Stoner. Win, probably.", "Pa says I'll get my head knocked off. But that's what helmets are for!"],
      ["I practise every night with a broom. I've beaten the broom four hundred times.", "The broom's very good, though. It doesn't give up."],
      ["When I'm a knight I'll get a horse. No — a Budmobile! Do you have a Budmobile? Can I touch it?", "I won't break it. I'll only touch it a little."],
    ],
    goodbyes: ["Go get 'em! Whoever 'em is!", "Bye! When I'm a knight, I'll remember you!"],
  },
  // The traveller: has been everywhere, and every story's taller than the last.
  traveller: {
    openers: {
      walking: ["Ah, a fellow walker! The road is a story, friend, and we're both in it.", "Walk with me a while — I've a tale for every step."],
      travelling: ["Another traveller! I've walked every road in Eladoria. Twice. Once backwards.", "The road provides, my friend. Mostly blisters. But also company."],
      chatting: ["— and that's when the lagoon swallowed the ship whole! Oh, hello. You'll want to hear this.", "Ah, an audience! Sit, sit. Well — stand. I'll talk."],
      standing: ["Resting my feet. They've seen more of Eladoria than most kings.", "Hello! Have you been to Hashenza? No? Oh, you must. Let me tell you why."],
    },
    aboutPlace: (fact) => `Now, here's a thing: ${fact} I've seen stranger, mind. Much stranger.`,
    topics: [
      ["I once crossed the whole Long Lake on a raft of empty barrels. Took nine days.", "Ran out of food on day two. Ate a barrel. Wouldn't recommend it. Bit oaky."],
      ["Out in the western sands there are ruins older than the crown. I've seen them! From very far away. In a sandstorm.", "Could have been a hill. But a very ANCIENT-looking hill, friend."],
      ["They say beyond the sea there are lands with no Za at all. Imagine.", "I don't believe it. Nobody could live like that."],
    ],
    goodbyes: ["May your road be long and your boots dry!", "Farewell, friend. Tell my stories — make them bigger."],
  },
  // The woodsman: few words, all of them warnings.
  rangerMan: {
    openers: {
      walking: ["Keep your voice down. Things listen out here.", "…You need something? Walk while you ask."],
      travelling: ["Road's no place to stand about. Talk fast.", "You're loud. Out here, loud gets you killed."],
      chatting: ["We were trading tracks. You want in, you keep quiet.", "Mm. You. What."],
      standing: ["Watching the treeline. Don't block it.", "Something's moving in the woods. Always is."],
    },
    aboutPlace: (fact) => `${fact} Watch yourself.`,
    topics: [
      ["The King's archers hunt alone. You won't see one till there's an arrow in you.", "If you spot one crouched in the brush — you're already in range. Close in fast. They hate that."],
      ["Stoners keep their distance. Then they jump. Watch the ground — when it glows, move.", "Don't stand where they're looking. That's all the advice there is."],
      ["Mutants charge in a straight line. Step aside. Let the tree take the hit.", "Trees win. Trees always win."],
    ],
    goodbyes: ["Stay off the open ground.", "Go. Quietly."],
  },
  // The tracker: dry, sharp, and unimpressed by city folk.
  rangerWoman: {
    openers: {
      walking: ["Oh good, a city boy. Try not to step on anything that bites.", "Walking somewhere? You're doing it loudly. Impressive."],
      travelling: ["Lost? You look lost. You've got that 'which way's north' face.", "Nice armour. Shiny. Every bandit in the woods agrees."],
      chatting: ["We were talking about tracking. You wouldn't understand. You've got shoes for walking in a palace.", "Hm. Look who's wandered up."],
      standing: ["I'm resting. Not that you'd know what rest looks like out here. It looks like this.", "You need directions? Downhill's that way. Everything else is up."],
    },
    aboutPlace: (fact) => `${fact} But what do I know. I only live here.`,
    topics: [
      ["People pay me to find their lost goats. The goats are always in the same field. Every time.", "I don't tell them. Pays the bills."],
      ["I tracked a Stoner for three days once. Found it sleeping. Snoring. Blue drool everywhere.", "Let it sleep. Some battles you win by walking away."],
      ["You know what kills more travellers than mutants? Bad boots. Get good boots.", "And stop wearing that much metal. You sound like a cutlery drawer."],
    ],
    goodbyes: ["Try not to die. It's bad for business.", "Off you go. Watch your feet."],
  },
};

/** What each kind is called when they talk. */
const TITLES: Record<string, string> = {
  men: "Townsman",
  peasantgirl: "Peasant Girl",
  women: "Lady",
  villagerMan: "Old Villager",
  villagerWoman: "Villager",
  farmhand: "Farmhand",
  traveller: "Traveller",
  rangerMan: "Woodsman",
  rangerWoman: "Tracker",
};

/** What a passer-by of this look is called. */
export function crowdTitle(skin: string): string {
  return TITLES[skin] ?? "Passer-by";
}

/** Anyone not one of the kinds above talks like the city's loud man (the most usual look). */
function personalityOf(skin: string): Personality {
  return PEOPLE[skin] ?? PEOPLE.men;
}

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

/**
 * A fresh little conversation with a passer-by (`npcId` — the dialogue tree is theirs): their opener for what they were doing, and his
 * choice — ask about the place (its news, in their voice), let them go on about their own thing (a few lines, he can cut them off),
 * or leave.
 */
export function buildCrowdChat(npcId: string, skin: string, place: CrowdPlace, activity: CrowdActivity): DialogueTree {
  const p = personalityOf(skin);
  const label = crowdTitle(skin);
  const bye = pick(p.goodbyes);
  const topic = pick(p.topics);
  const fact = pick(placeFacts(place));
  const end = (text: string): DialogueChoice => ({ id: "end", text, nextNodeId: "bye" });
  const nodes: Record<string, DialogueNode> = {
    start: {
      id: "start",
      speaker: label,
      text: pick(p.openers[activity]),
      choices: [
        { id: "place", text: place.kind === "road" ? "Anything I should know about the road?" : `What's the news in ${place.name}?`, nextNodeId: "place" },
        { id: "yap", text: "What's on your mind?", nextNodeId: "topic-0" },
        end("Never mind."),
      ],
    },
    place: { id: "place", speaker: label, text: p.aboutPlace(fact, place), choices: [{ id: "yap", text: "Anything else?", nextNodeId: "topic-0" }, end("Thanks.")] },
    bye: { id: "bye", speaker: label, text: bye, choices: [{ id: "close", text: "(Leave)", nextNodeId: null }] },
  };
  topic.forEach((line, i) => {
    const last = i === topic.length - 1;
    nodes[`topic-${i}`] = {
      id: `topic-${i}`,
      speaker: label,
      text: line,
      choices: last
        ? [end(pick(["Right…", "Good to know.", "I'll keep that in mind.", "Okay then."]))]
        : [{ id: "more", text: pick(["Go on.", "And?", "Uh-huh…", "Really?"]), nextNodeId: `topic-${i + 1}` }, end("I should go.")],
    };
  });
  return { npcId, startNodeId: "start", nodes };
}
