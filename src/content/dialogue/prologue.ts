// src/content/dialogue/prologue.ts
// The flashbacks' conversations (Chapters One and Two, long before Clipper — see docs/STORY_BIBLE.md): King J.R. Zaza's court in
// Kushtar — La Mousse, his right hand; Benjamin Haze, his oldest friend and governor; his sons Cone and Doobie — and, years later, as
// Cone: his father, his wife Chantal and their little boy. The missions are in content/story/missions.ts, the scenes in
// content/cutscenes/story/prologue.ts.
//
// Voices (the bible's): the King humble, warm, explaining every choice — he never wanted to kill anyone; La Mousse dry and devoted
// ("like Alfred"); Benjamin Haze an old soldier's bluntness with a friend's grin; Cone open-hearted, cocky, always asking the same
// respect for his brother; Doobie cool, sparing, wounded under it. The player's replies are the King's in Chapter One, Cone's in Two.

import type { DialogueTree } from "../../types";
import { chat } from "./chat";

export const PROLOGUE_TREES: Record<string, DialogueTree> = {
  // ====================== Chapter One: the King's morning ======================
  "p1-la-mousse": chat("la-mousse", "La Mousse", [
    ["Your Majesty. Three petitions, two complaints about the fountain, and a farmer who insists you owe him a goat.", "Do I owe him a goat?", "Start with the goat."],
    ["Technically, Sire. You ate it. At his daughter's wedding. You said it was the finest goat in Eladoria.", "Then pay him for two.", "It was a very fine goat."],
    ["Already done. ...Benjamin's waiting on you at the Rathaus, and he has that face on. The one that means business."],
  ]),
  "p1-benjamin": chat("benjamin-haze", "Benjamin Haze", [
    ["Jay. A rider from Stickyvale, half dead. Stoners came down on it at dawn. The Holy Royal Knights are holding the square, and they've asked for you by name.", "Then I'll go.", "How many?"],
    ["Fifteen, if the rider can count. It's a long ride, Jay. By the time you've saddled up there may be nothing left to save.", "I won't be riding.", "Have a little faith."],
    ["...It did, damn you. One more thing — the Skunk boy's been training again. Seven years now. Every fight you've ever fought, he's studied.", "Jürgen?", "Good for him."],
    ["Good for him, he says. The boy wants your head, Jay. His father taught him to hate this house before he could walk."],
    ["Go on, then. And see La Mousse on your way out — he's been three years in a barn with a surprise for you, and it might just get you there in time. Act surprised."],
  ]),
  "p1-cone": chat("cone-zaza", "Cone Zaza", [
    ["Father! Watch this — I've got it now, I swear —", "Show me.", "Careful with the fountain."],
    [
      "(Blue-white lightning crackled between his fingers, jumped the gap, and fizzled in a puff of smoke.) ...That was the warm-up.",
      "It was a fine warm-up.",
      "Breathe first. Then let it go.",
    ],
    ["Doobie says I show off. ...I don't show off. I just — want you to see it.", "I see it. I see both of you.", "Then show your brother too."],
    ["...I'll get him to come and watch. He never does. But I'll get him."],
  ]),
  "p1-doobie": chat("young-doobie", "Doobie Zaza", [
    ["Father. Come to watch Cone singe his sleeves again? The whole plaza's watching. They always are.", "I came to see you.", "They watch you too, son."],
    ["...Do they. They look at me and see 'Cone's brother'. Do you know what that's like? No. You wouldn't.", "Then show them Doobie.", "I know what envy does to a man."],
    ["Maybe I will. One day. ...Benjamin says you're riding out. Don't burn too much of the west, Father. Some of us have to inherit it."],
  ]),
  "p1-benjamin-night": chat("benjamin-haze", "Benjamin Haze", [
    ["Commander of the Guard. The Skunk boy. ...You know his father will never forgive you for being kind to him.", "That's his father's burden.", "I know."],
    ["And if the boy can't put it down either? ...Go to bed, Jay. You've had a long day of being better than everyone."],
  ]),
  "p1-la-mousse-after": chat("la-mousse", "La Mousse", [["She flies like a dream, Sire. Mind the steering — she pulls left. Like Benjamin after supper.", "Noted."]]),
  "p1-benjamin-after": chat("benjamin-haze", "Benjamin Haze", [["Go on, then. The kingdom won't save itself. ...It usually waits for you to do it.", "Ha."]]),
  "p1-cone-after": chat("cone-zaza", "Cone Zaza", [["When I'm King, I'm going to be just like you. Except with lightning. Lightning is better.", "Fire's warmer."]]),
  "p1-doobie-after": chat("young-doobie", "Doobie Zaza", [["Go. They're waiting for you. They're always waiting for you.", "I'll be back for supper."]]),

  // ====================== Chapter Two: as Cone ======================
  "p2-doobie": chat("young-doobie", "Doobie Zaza", [
    ["Couchers on the north road, the guard says. Six of them, asleep in a ditch with the King's tax wagon. Go on. Be a hero.", "Come with me.", "Only if you come."],
    ["...Why? So they can cheer for you twice?", "So they can cheer for us.", "Because I want my brother there."],
    ["...Fine. I'll watch. From the road. Don't expect me to clap."],
  ]),
  "p2-king": chat("king-zaza", "King Zaza", [
    ["He took him from the stables. No struggle. A note on the saddle. ...Jürgen Skunk wants the Holy Za. For your brother.", "Then give it to him.", "I'll go."],
    ["I'll give him a stone. Not the stone. It will look the same to a man who's never held it.", "And if he knows?", "He'll kill Doobie."],
    ["He won't know. A man who wants a thing that badly never really looks at it. ...Benjamin has it ready. Take it to the old tower on the west road, alone."],
    ["Bring your brother home, Cone. Whatever he says to you. Whatever they've done to him. Bring him home."],
  ]),
  "p2-benjamin-ransom": chat("benjamin-haze", "Benjamin Haze", [
    ["Here. Wrapped in the King's own cloak, so it looks the part. Heavy, isn't it? Heavier than the real one, between you and me.", "What if he opens it?", "Thank you, Ben."],
    ["Then you smile and you hit him very fast, boy. ...Go. The tower's west, past the gate, up the old road. Watch the trees."],
  ]),
  "p2-king-heir": chat("king-zaza", "King Zaza", [
    ["One more year, and then I'm done. I'll sit in the garden, grow tomatoes, and tell everyone how I did it better.", "You'll hate it.", "The kingdom isn't ready for that."],
    ["Probably. But it's yours next, Cone. I want you to know why it's you — so you never think it's because they like your face.", "Why, then?", "Is it because of the lightning?"],
    ["Because you've never once asked for it. And because every time they cheer for you, you turn round and look for your brother."],
    ["Never go against what you know is right, son. Not for a crown. Not for anyone. ...Write that down. I'll forget I said it."],
  ]),
  "p2-chantal": chat("chantal-zaza", "Chantal Zaza", [
    ["There he is. Your son has decided he's a knight. He's knighted the fountain, two pigeons and La Mousse.", "Only two pigeons?", "He gets that from you."],
    ["...Cone. When you're King — will we still have mornings like this? Just us?", "Every morning. I promise.", "We'll make them."],
    ["...Go on. Your father wants you. He always wants you."],
  ]),
  "p2-little-clipper": chat("little-clipper", "Clipper", [
    ["Papa! I'm a knight! Kneel! ...Kneel, Papa!", "I kneel to no one.", "Yes, Sir Clipper."],
    ["...Not even me?", "...Only to you."],
  ]),
  "p2-la-mousse": chat("la-mousse", "La Mousse", [
    ["Prince Cone. The old girl's polished and fuelled, should you need to be somewhere fast. She was built for your father, but she likes you.", "She likes everyone.", "Will she be mine one day?"],
    ["She'll go to whoever needs her. ...One day, Sire, a Zaza will need her more than anyone ever has. I hope I'm still about to see it."],
  ]),
  "p2-king-after": chat("king-zaza", "King Zaza", [["Go on, son. And Cone — look after your brother. He'd never ask.", "I will."]]),
  "p2-chantal-after": chat("chantal-zaza", "Chantal Zaza", [["Not now, Cone. ...I'm tired. Go and see your father.", "...All right."]]),
  "p2-benjamin-za": chat("benjamin-haze", "Benjamin Haze", [
    ["...Jay. I'm sorry. I'm so sorry. He was the best of us. Tell me what you want done and I'll do it. Anything.", "Take it away from here.", "Hide the stone."],
    ["The Za? ...Where? There's nowhere he won't look. He'll tear Eladoria down stone by stone.", "The mountain. The old box.", "Somewhere only you and I know."],
    ["...The Hotbox. On the Giant. Nobody's been up there in fifty years. ...I'm an old man, Jay. My chest's no good. I may not come back down.", "Then don't come back.", "I know. I'm sorry."],
    ["Ha. ...That's the most honest thing you've said in forty years. All right. Clear me the west road, and I'll take her the rest of the way."],
  ]),
};
