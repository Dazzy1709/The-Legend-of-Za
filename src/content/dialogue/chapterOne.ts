// src/content/dialogue/chapterOne.ts
// Chapter One's conversations: "The Holy Royal Knights" — Clipper's
// eighteenth birthday, the summons to Kushtar, his first two orders, and
// what happened in Hashbury. The missions that use them are in
// content/story/missions.ts, the scenes between them in
// content/cutscenes/story/chapterOne.ts.
//
// Clipper as the user wrote him: cool, a little cold, easy to talk into
// things; wants fun and to look good, not to be a hero — but his compass
// points true, his friends and family are everything to him, and he does
// not bend.

import type { DialogueTree } from "../../types";
import { chat } from "./chat";

export const CHAPTER_ONE_TREES: Record<string, DialogueTree> = {
  // ---------- Eighteen ----------
  "k1-mama": chat("mama-cordozar", "Mama Cordozar", [
    ["There he is! Eighteen years old. Come here — no, don't make that face, come HERE.", "Mama. People are watching.", "Alright, alright. One hug."],
    ["Let them watch. Fifteen years ago Chronic carried you through that door, all knees and nightmares. Look at you now.", "I turned out alright, didn't I?", "You did good, Mama."],
    [
      "You turned out stubborn. And brave. And far too handsome for your own good. There's cake inside, and you'll eat it, all of it.",
      { text: "Thank you. For everything. I mean it.", rep: { target: "cordozar", amount: 5 } },
      "Save me the big piece.",
    ],
  ]),
  "k1-mary-jane": chat("mary-jane", "Mary Jane", [
    ["Happy birthday, Clipper. I... made you something. Don't laugh.", "I never laugh.", "Is it a cake? Mama already made a cake."],
    ["It's a charm. River stone, from where you taught me to skip them. It's for luck. You're always running into trouble.", "Trouble runs into me. Big difference."],
    [
      "Sure it does. Just... keep it on you. Promise?",
      { text: "I promise. I'll never take it off.", rep: { target: "mary-jane", amount: 6 } },
      { text: "For you? Anything.", rep: { target: "mary-jane", amount: 4 } },
    ],
  ]),
  "k1-kenny-yard": chat("kenny-mousse", "Kenny Mousse", [
    ["Eighteen! An old man. You'll be growing a beard and complaining about your back next.", "Says the guy who still can't grow one."],
    ["Low blow, Zaza. Low blow. I've got a present for you — a real one. Later. It's... big.", "How big?", "Now I'm worried."],
  ]),
  "k1-snoop-field": chat("snoop", "Snoop Cordozar", [
    ["Before cake: tradition. The couchers are back in Papa Mousse's Haze field. Every year, right on your birthday.", "They do it on purpose, I swear."],
    ["Go on, birthday boy. Show 'em that famous sword arm. I'll... supervise.", "You'll watch.", "Try to keep up."],
  ]),
  "k1-snoop-field-wait": chat("snoop", "Snoop Cordozar", [["They're right there, in the field. Go on — I'm right behind you. Way behind you."]]),
  "k1-snoop-proud": chat("snoop", "Snoop Cordozar", [["A Holy Royal Knight. From OUR house. Father's going to pretend he's not proud. He's proud."]]),

  // ---------- The Royal Seal ----------
  "k1-chronic-oath": chat("chronic-cordozar", "Chronic Cordozar", [
    ["Listen to me, and listen well. Fifteen years I've kept you hidden. Now the palace sends for you by name.", "They don't know who I am, Chronic. They know my sword."],
    ["Pray that's all they know. In Kushtar, you are Clipper Cordozar. My son. Nothing more. Never say the name Zaza inside those walls.", "Cordozar. Got it."],
    ["And whatever the King tells you — think before you obey. A crown is very good at making men forget who they are.", "It's the Holy Royal Knights. They protect people.", "I'll be careful."],
    ["...Go on, then. Make us proud. And come home.", { text: "I always come home.", rep: { target: "cordozar", amount: 4 } }],
  ]),
  "k1-kenny-budmobile": chat("kenny-mousse", "Kenny Mousse", [
    ["THERE you are. Happy birthday — late. Grandpa La Mousse built her with the inventors of Ganjagrad. For King Zaza himself.", "Kenny... is that a flying machine?"],
    ["No magic. Just hot air, Haze oil and a lot of swearing. He said one day a Zaza would need her more than he did.", "Kenny. Nobody can know that name."],
    ["Then it's a good thing nobody can catch you in her. She's yours, brother. Take her up — gently.", { text: "Thank you. Really.", rep: { target: "mousse", amount: 6 } }],
  ]),
  "k1-kenny-farewell": chat("kenny-mousse", "Kenny Mousse", [
    ["A knight. You. Don't forget us little people when you're rich and famous, alright?", "Never."],
    ["I had a present for you, you know. A big one. It's... not ready yet. When you're back — I swear, you'll lose your mind.", "Now I'm curious.", "Kenny, what did you do."],
  ]),

  // ---------- The Holy Royal Knights ----------
  "k1-jeremias-orders": chat("jeremias-blunt", "Sir Jeremias Blunt", [
    ["Two orders, Sir Clipper. Listen carefully — I don't repeat myself, and the King doesn't forgive.", "I'm listening."],
    ["First: Trichome Glen, north-west of the capital. Kushers have come down from the Giant's foothills. They've the village surrounded. Clear them out.", "How many?"],
    ["Enough that the last knight we sent came back in two pieces. Second: come back here when you're done. There's a sealed package that must reach Hashbury.", "A knight on delivery duty?"],
    [
      "A knight does what the crown asks. Glen first — but not with that butter knife. The Headshop south of the plaza sells proper steel. Then get a cup at the Coffeeshop — you look half dead already — and buy a healing herb from a dealer — they keep to the quiet corners by the wall. And stop by the Stoners Hall: the challenges posted there pay well, and a knight who does them gets strong fast. Try not to die on your first day — the paperwork is dreadful.",
      { text: "I'll be back before you miss me.", rep: { target: "jeremias", amount: 3 } },
      "I don't die.",
    ],
  ]),

  // ---------- First Orders: Trichome Glen ----------
  "k1-glen-elder": chat("glen-elder", "Elder Moss", [
    ["Is it... is it over? They're gone? All of them?", "All of them. You're safe."],
    ["Three days they circled us like wolves. We sent word to the capital and thought no one would come. And then — one boy.", "One knight.", "Lucky for you I was free."],
    ["Take this purse. It isn't much — it's what the whole village could gather. You've earned every coin.", "Thank you, Elder.", "Keep half. Fix your fences."],
  ]),
  "k1-glen-elder-after": chat("glen-elder", "Elder Moss", [["Trichome Glen won't forget you, Sir Clipper. Come back when the garden's in bloom."]]),

  // ---------- Second Orders: The Sealed Package ----------
  "k1-jeremias-package": chat("jeremias-blunt", "Sir Jeremias Blunt", [
    ["Trichome Glen, cleared, on your first day. Hm. Don't let it go to your head — I already hear it in your walk.", "What walk?"],
    ["The package. Sealed with the King's own wax. You don't open it, you don't drop it, and you don't ask what's in it.", "What's in it?"],
    ["...I'll pretend I didn't hear that. Hashbury, due north. Hand it to Elder Rosin and nobody else. Go.", "On my way."],
  ]),
  "k1-hashbury-elder": chat("hashbury-elder", "Elder Rosin", [
    ["A knight! You must be the one from the palace. We were told to expect something — something sealed.", "Straight from the King. Sign here, or... whatever you do."],
    ["Ha! We don't sign much in Hashbury. Let me see it, then. Heavy little thing, isn't it? I wonder what—", "Don't open it. Apparently."],
  ]),
  "k1-hashbury-elder-wait": chat("hashbury-elder", "Elder Rosin", [["He went that way — down the road! Please, Sir Knight, if the King hears of this..."]]),

  // ---------- Against the Crown ----------
  "k1-father": chat("hashbury-father", "Tobin Hayes", [
    ["You... you fought them. Your own knights. For us. Why?", "Because somebody had to.", "Don't make me say it twice — we need to go."],
    ["They'll come back. More of them. They'll kill you for this.", "They'll have to catch me first. Get Lena and Pip. We're leaving — now."],
  ]),
  "k1-mother": chat("hashbury-mother", "Lena Hayes", [["Please — Tobin knows the way out of the village. Talk to him. Hurry."]]),
  "k1-child": chat("hashbury-child", "Pip Hayes", [["Are the bad knights gone?"]]),

  // ---------- The Banished Man ----------
  "k1-chronic-rumour": chat("chronic-cordozar", "Chronic Cordozar", [
    ["There's something I've never told you. Something guards whisper at night, when the wine's gone and the fire's low.", "Go on."],
    ["Years ago there was a warrior. The strongest in all of Eladoria, they said — stronger than any knight. He stood against the royal family. Against their commands.", "What happened to him?"],
    [
      "Sentenced to death. Banished. Everyone believed he died out there. But people swear they've seen a figure near the mountain nobody can reach — far from any road. His shape. His walk.",
      "Ghost stories, Chronic.",
    ],
    ["Maybe. But the legend says he knows the truth about Eladoria. About the crown. About everything they've buried.", "A dead man on a mountain. Sure.", "I'm not chasing rumours."],
    ["...Then don't. But you swore to find the truth, son. Sometimes the truth lives where nobody wants to look.", "Goodnight, Chronic."],
    [
      "One more thing. Whatever comes next — the crown won't forget Hashbury, and the next knights they send won't be boys. Before you go anywhere, train. The Battle Area, west across the river: take the Survival Challenge there, round after round, till nothing they send can stop you.",
      "I'll train.",
      "I'm strong enough.",
    ],
    ["Strong enough is what dead men say. Go. Train. Then we'll talk about mountains.", "Alright, alright."],
    ["Oh — and Kenny's been waiting all night by his family's barn. Something about your birthday present. Go and see him before he bursts.", "I will."],
  ]),
};
