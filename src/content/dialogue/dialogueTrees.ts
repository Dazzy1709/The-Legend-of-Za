// src/content/dialogue/dialogueTrees.ts
// Every conversation, by id. An NPC's placement names their usual one;
// the story picks others while it's on (a talk objective's `dialogue`, or
// a mission cast's — see MissionManager.dialogueFor). Story conversations
// are written with chat() below: a run of exchanges, each with Clipper's
// possible replies.

import type { DialogueTree } from "../../types";
import { chat } from "./chat";
import { CHAPTER_ONE_TREES } from "./chapterOne";
import { CHAPTER_TWO_TREES } from "./chapterTwo";
import { CHAPTER_FOUR_TREES } from "./chapterFour";
import { CHAPTER_FIVE_TREES } from "./chapterFive";
import { PROLOGUE_TREES } from "./prologue";

// ---------- Story conversations, chapter by chapter ----------

const STORY_TREES: Record<string, DialogueTree> = {
  // Chapter One
  "c1-snoop-morning": chat("snoop", "Snoop Cordozar", [
    ["Finally. Mama made eggs, the eggs went cold, and now she's blaming ME.", "Sorry. Long night.", "You ate them, didn't you?"],
    ["...Maybe two. Listen — Father's coming back from Kushtar today. A day early. He never comes back early.", "Is something wrong?"],
    ["He's a royal guard, Clipper. Something's always wrong. Just... stay close today, alright?", "Alright, brother."],
  ]),
  "c1-chronic": chat("chronic-cordozar", "Chronic Cordozar", [
    ["The king's riders are in every square of Kushtar. They're nailing up a new decree.", "What does it say?"],
    ["A reward. For 'the son of the traitor Cone Zaza'. Alive, if possible.", "...Me.", "Sixteen years, and now?"],
    ["Something has changed in the palace. Doobie is searching again — harder than ever.", "What do we do?"],
    [
      "Today? Nothing different. You help Steven at the harbour like any other day. You keep your head down. And you tell no one who you are.",
      { text: "I will. Thank you — for everything.", rep: { target: "cordozar", amount: 5 } },
      "I'm tired of hiding.",
    ],
  ]),
  "c1-steven": chat("steven-jungleboy", "Steven Jungleboy", [
    ["Clipper! Just in time. The master's fish crates came in on the morning boat and my back is done.", "Where do you need me?"],
    ["Grab the crate off the jetty and bring it up the quay. I'll owe you an ale. Maybe half an ale.", "Half an ale it is."],
  ]),
  "c1-steven-after": chat("steven-jungleboy", "Steven Jungleboy", [
    ["That was Tim Kush. Olaf's big brother. Remember him? Used to steal our lunches.", "I remember."],
    ["He runs with a crew now. The Opps. Their boss is some lad called Aubrey Gramm — poor as dirt and twice as hungry.", "What do they want with Haze?"],
    ["No idea. But they asked about you by name, Clipper. A Zaza name. I didn't say a word.", { text: "Thanks, Steven. I owe you more than half an ale.", rep: { target: "steven", amount: 5 } }],
  ]),
  "c1-kenny": chat("kenny-mousse", "Kenny Mousse", [
    ["You heard all that, didn't you. Of course you did. Half of Splifford heard.", "Your father's just scared.", "He's wrong about you."],
    ["Maybe. Hey — you want to see something nobody's seen in sixteen years?", "Always."],
    ["Grandpa's old shed. He made Father swear never to open it. Father never did. I did.", "Kenny..."],
    ["Go on. Open it. Trust me.", "Alright."],
  ]),
  "c1-mary-jane": chat("mary-jane", "Mary Jane", [
    ["You're late. The sun nearly went down without you.", "Couldn't let that happen.", "Busy day."],
    ["Mother came home from the palace last night. She works in the kitchens there, you know that.", "How is she?"],
    ["Frightened. Men came to the kitchens asking about 'the Cordozar boy's cousin'. Asking about a scar on your wrist.", "...What did she tell them?"],
    ["Nothing. She's not stupid. But Clipper — whoever you really are... be careful. Please.", { text: "I will. For you.", rep: { target: "mary-jane", amount: 10 } }, "I'm just Clipper."],
  ]),

  // Chapter Two
  "c2-mama": chat("mama-cordozar", "Mama Cordozar", [
    ["You came to us with nothing but holes in your shoes. Now look at you.", "You saved my life."],
    ["We gave you a bed. You grew into it. Now go and find out who you are — but come home after.", { text: "I promise, Mama.", rep: { target: "cordozar", amount: 5 } }],
    ["And Clipper? Bring Snoop back in one piece. I only have the one.", "I'll watch his back."],
  ]),
  "c2-jeremias": chat("jeremias-blunt", "Sir Jeremias Blunt", [
    ["Well, look at this. Two country boys and a flying cart. Papers.", "A letter from Chronic Cordozar, royal guard."],
    ["Cordozar... I know the name. Steady man. Dull, but steady.", "He speaks well of you too.", "He calls you 'that peacock'."],
    ["Hm. The city's full of the king's riders today. Keep your heads down, cause no trouble, and you're welcome in Kushtar.", "Thank you, sir."],
  ]),
  "c2-snoop-plaza": chat("snoop", "Snoop Cordozar", [
    ["Clipper. Breathe. She's up there and you're down here, and that's where you both have to stay. For now.", "That was my mother."],
    ["I know. I'm sorry. But if anyone in this crowd looks twice at your face, it's over.", "Then where do we go?"],
    ["Olaf Kush lives in the alleys off the market. If anyone knows what his brother Tim is planning, it's him.", "Let's find Olaf."],
  ]),
  "c2-snoop-kushtar": chat("snoop", "Snoop Cordozar", [["I'm keeping an eye out. Go on — I've got your back.", "Thanks, Snoop."]]),
  "c2-olaf": chat("olaf-kush", "Olaf Kush", [
    ["...Clipper? Clipper from school? Huh. Thought the river took you or something.", "Hello, Olaf."],
    ["Don't look at me like that. It's Fotuenty, not poison. Keeps my head quiet. People call me a keefer. Whatever.", "I'm not judging."],
    ["Tim was here last night. Him and that Gramm, and a rich boy with a sword — an El Hashish, if you can believe it.", "Doobie's son?"],
    [
      "They kept talking about a governor. Haze. His papers are in the Ancient Library, apparently. They're going in tonight.",
      { text: "Thank you, Olaf. Really.", rep: { target: "olaf", amount: 10 } },
    ],
  ]),

  // Chapter Three
  "c3-emily": chat("emily-cookies", "Emily Cookies", [
    ["Clipper?! Is that really — oh, I mean. Good day. Hello.", "Hello, Emily."],
    ["What are you doing in Kushtar? It's not safe — the whole city's talking about some decree.", "I need to get into the Ancient Library. Tonight."],
    ["Tonight?! Father keeps the archive keys. He'd... well. He'd be asleep by the second bell.", "I wouldn't ask if it didn't matter."],
    [
      "...Fine. For you. Meet me at the library after dark. And Clipper — you owe me a dance at the Blaze Fest.",
      { text: "Deal.", rep: { target: "cookies", amount: 10 } },
      "Let's survive tonight first.",
    ],
  ]),
  "c3-jeremias": chat("jeremias-blunt", "Sir Jeremias Blunt", [
    ["You fought like a knight, boy. Thieves don't fight like that. Princes are taught to.", "I'm not a prince."],
    ["No? I served under King Zaza when I was a squire. You have his way of standing.", "...What will you do?"],
    ["Tonight? Nothing. I didn't see you. But by morning the king will seal every gate. Be gone before he does.", { text: "Thank you, Sir Jeremias.", rep: { target: "jeremias", amount: 10 } }],
  ]),

  // Chapter Four
  "c4-mama": chat("mama-cordozar", "Mama Cordozar", [
    ["They came at dawn. Twenty of them. They knew exactly which house.", "Mama, are you hurt?"],
    ["Bruised. Angry. They took Chronic — for hiding 'the traitor's son' all these years.", "Where?"],
    ["The old watchtower on the river road. They're holding him there for the king's judgement. Or for you to come.", "Then I'm coming."],
  ]),
  "c4-kenny": chat("kenny-mousse", "Kenny Mousse", [
    ["You're going for him. Good. Take the Budmobile — it's fast, and the soldiers have never seen anything fly.", "Thanks, Kenny."],
    ["Snoop'll be right behind you. I'll stay and help Mama Cordozar and Father put the square back together.", { text: "Look after them.", rep: { target: "mousse", amount: 5 } }],
  ]),

  // Chapter Five
  "c5-mary-jane": chat("mary-jane", "Mary Jane", [
    ["It could be a trap, Clipper. A queen doesn't send letters to her lost son through a kitchen maid.", "It's her handwriting. I remember it."],
    ["Then go. But go at dusk like she says, and keep your sword close.", "I will."],
    ["...And come back. That's not a request.", { text: "I always come back.", rep: { target: "mary-jane", amount: 5 } }],
  ]),
  "c5-chantal": chat("chantal", "Chantal El Hashish", [
    [
      "I don't expect you to forgive me. I don't forgive me.",
      { text: "Maybe one day.", rep: { target: "chantal", amount: 10 } },
      { text: "You killed my father.", rep: { target: "chantal", amount: -5 } },
    ],
    ["The map. Go north before Doobie does. And Clipper — never let anyone touch that stone. Not even you. It changes people.", "Come with me."],
    ["Someone has to keep him looking the wrong way. Go.", "Goodbye... Mother."],
  ]),
  "c5-chronic": chat("chronic-cordozar", "Chronic Cordozar", [
    ["You've the map, the key and a boat. More than your grandfather's best friend had when he set out.", "And Snoop."],
    ["And Snoop. Keep him alive — his mother will have my head otherwise. Mine and yours.", "I will."],
    ["Rest tonight. At dawn you go north, to where the river is born. And Clipper... I'm proud of you, son.", { text: "...Thank you. Father.", rep: { target: "cordozar", amount: 15 } }],
  ]),
};

// ---------- Everyday conversations (between story moments) ----------

const HOME_TREES: Record<string, DialogueTree> = {
  "snoop-home": chat("snoop", "Snoop Cordozar", [["Mama says if you track mud in again she's selling you to the next boat. I said she'd get a good price.", "Very funny."]]),
  "chronic-home": chat("chronic-cordozar", "Chronic Cordozar", [["Keep your eyes open, Clipper. Splifford is quiet. Quiet isn't the same as safe.", "Yes, sir."]]),
  "mama-home": chat("mama-cordozar", "Mama Cordozar", [["There's bread on the table and a broom by the door. You can have one if you use the other.", "I'll sweep after."]]),
  "kenny-home": chat("kenny-mousse", "Kenny Mousse", [["Father says Haze plants don't grow themselves. I say neither do I, and yet here I am.", "Hang in there, Kenny."]]),
  "papa-mousse-home": chat("papa-mousse", "Papa Mousse", [["If you see my son, tell him the plants need water. And so does his head.", "I'll tell him."]]),
  "mary-jane-home": chat("mary-jane", "Mary Jane", [["Mother's at the palace again this week. The house is quiet without her. Too quiet.", "Want company at the pier later?"]]),
  "steven-docks": chat("steven-jungleboy", "Steven Jungleboy", [["The river's high today. Good for the boats, bad for my back.", "Need a hand?"]]),
};

export const DIALOGUE_TREES: Record<string, DialogueTree> = {
  ...STORY_TREES,
  ...CHAPTER_ONE_TREES,
  ...CHAPTER_TWO_TREES,
  ...CHAPTER_FOUR_TREES,
  ...CHAPTER_FIVE_TREES,
  ...PROLOGUE_TREES,
  ...HOME_TREES,
  "emily-cookies-intro": {
    npcId: "emily-cookies",
    startNodeId: "start",
    nodes: {
      start: {
        id: "start",
        speaker: "Emily Cookies",
        text: "Oh — I didn't see you there. My father says a judge's daughter shouldn't be seen chatting in the street. But... maybe just this once.",
        choices: [
          {
            id: "chat",
            text: "Just this once, then.",
            nextNodeId: null,
            reputationDelta: { target: "cookies", amount: 5 },
          },
          { id: "end", text: "[End conversation]", nextNodeId: null },
        ],
      },
    },
  },
  "jeremias-blunt-intro": {
    npcId: "jeremias-blunt",
    startNodeId: "start",
    nodes: {
      start: {
        id: "start",
        speaker: "Jeremias Blunt",
        text: "Ah, another admirer? I'd love to chat, but the city doesn't guard itself. Try to keep up if you ever pick up a blade.",
        choices: [{ id: "end", text: "[End conversation]", nextNodeId: null }],
      },
    },
  },
  "olaf-kush-intro": {
    npcId: "olaf-kush",
    startNodeId: "start",
    nodes: {
      start: {
        id: "start",
        speaker: "Olaf Kush",
        text: "...Oh. Didn't hear you come up. I was just... thinking. About stuff. You want something, or you just gonna stand there?",
        choices: [
          {
            id: "leave-be",
            text: "Just passing through.",
            nextNodeId: null,
          },
          { id: "end", text: "[End conversation]", nextNodeId: null },
        ],
      },
    },
  },
  "bobby-johnson-intro": {
    npcId: "bobby-johnson",
    startNodeId: "start",
    nodes: {
      start: {
        id: "start",
        speaker: "OG Bobby Johnson",
        text: "Well well. Another face come to admire the legend. Careful — charm this potent's been known to cause fainting.",
        choices: [
          {
            id: "eye-roll",
            text: "(Roll your eyes.)",
            nextNodeId: null,
          },
          { id: "end", text: "[End conversation]", nextNodeId: null },
        ],
      },
    },
  },
};
