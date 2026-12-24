// src/content/dialogue/barks.ts
// Barks: the short lines characters shout in speech bubbles during play
// (not conversations — those are dialogueTrees.ts). Every line lives
// here, grouped by voice (a kind of speaker) and by the moment that
// triggers it. To give a character new lines, add to its voice; for a new
// kind of character, add a voice and point its config at it (enemy
// archetypes: `voice` in CombatConfig.ts). The engine picks a random line
// for the moment, never the same one twice in a row, and the timing
// rules below keep anyone from talking over themselves.

/** The moments a character can say something. */
export type BarkTrigger =
  /** Just noticed the player — said during the taunt. */
  | "spotted"
  /** Every so often while running the player down. */
  | "chasing"
  /** Now and then as a swing starts. */
  | "attacking"
  /** Took a hit. */
  | "hurt"
  /** The player hit them before they'd noticed. */
  | "provoked"
  /** The player got away. */
  | "gaveUp"
  /** Last words. */
  | "defeated";

export type VoiceLines = Partial<Record<BarkTrigger, string[]>>;

export const VOICES = {
  /** The plugs round the cities — you owe them, and they want it back. */
  debtCollector: {
    spotted: ["You owe me money!", "Time's up, pal!", "Bring me my weed!", "There you are!", "Pay up. Now.", "Thought you could hide from me?"],
    chasing: ["Where's my money?!", "Let's settle this now!", "You can't run forever!", "Get back here!", "Pay what you owe!", "I want my stash back!"],
    attacking: ["Pay up!", "Interest is due!", "This is for my weed!", "Take that!"],
    hurt: ["Ugh!", "That all you got?", "Big mistake!", "Oh, you'll pay for that."],
    provoked: ["Oh, you're dead now!", "Wrong move!", "Now you owe me double!"],
    gaveUp: ["This ain't over!", "I'll find you!", "Next time, you pay!"],
    defeated: ["Keep... the change...", "Ugh... not my stash..."],
  },
  /** Leonard, the heavy plug — fewer words, same debt. */
  brute: {
    spotted: ["You. Me. Now.", "Boss wants his money!", "Smash time!", "Pay or bleed."],
    chasing: ["Stand still!", "Gonna flatten you!", "Where's the cash?!"],
    attacking: ["Hrraah!", "Crush!", "Pay up!"],
    hurt: ["Grr!", "Tickles.", "Hah!"],
    provoked: ["Now I'm mad!", "You'll regret that!"],
    gaveUp: ["Bah! Too fast...", "Next time, the money..."],
    defeated: ["Ooof...", "Boss... gonna be mad..."],
  },
  /** A mogger — out in the wilds with his hazers, and he wants you to know how good he looks. */
  mogger: {
    spotted: ["Look at you. Now look at me.", "Ever seen a jawline like this?", "You just got mogged.", "Boys — handle the ugly one."],
    chasing: ["Running won't fix that face!", "Can't outrun perfection!", "Keep up, peasant!"],
    attacking: ["Feel the jawline!", "Mogged!", "Too pretty to lose!"],
    hurt: ["Not the face!", "You scratched the face?!", "Lucky."],
    provoked: ["You touched the face. You're done.", "Oh, now it's personal!"],
    gaveUp: ["Not worth sweating for.", "I'm too good-looking for this."],
    defeated: ["Still... prettier than you...", "Tell them... I looked good..."],
  },
  /** A Stoner — a blue demon the Za's magic took: mocking, from a distance. */
  stoner: {
    spotted: ["Ooh... fresh one.", "The Za sees you.", "Come closer. I won't bite. Much.", "Smell that? That's fear."],
    chasing: ["Running already?", "The Za always finds you.", "Faster, little man!", "Ha! Look at him go!"],
    attacking: ["Catch!", "Feel the Za!", "Down you go!", "Hah!"],
    hurt: ["Ngh— cute.", "That tickled.", "Do that again. I dare you."],
    provoked: ["Now you've woken me.", "Oh, you'll regret that."],
    gaveUp: ["Run, then. It's in you too.", "Another time..."],
    defeated: ["The Za... lets me go...", "Free... at last..."],
  },
  /** One of the King's archers — his secret assassins: few words, all business. */
  archer: {
    spotted: ["Target sighted.", "There.", "It's him.", "Mark."],
    chasing: ["Keep him in sight.", "Don't lose him.", "Flank left."],
    attacking: ["Loose.", "For the crown.", "Hold still.", "Now."],
    hurt: ["Tch.", "Grazed.", "Still standing."],
    provoked: ["He's seen me.", "Engaging."],
    gaveUp: ["Lost him.", "He's gone. Report it."],
    defeated: ["The crown... will know...", "Tell the King..."],
  },
  /** The Opps — Aubrey Gramm's people, hunting the Holy Za (and the Zaza boy). */
  opps: {
    spotted: ["It's the Zaza boy!", "Aubrey wants him breathing!", "Found you, prince.", "Where's Haze's stone, Zaza?"],
    chasing: ["Don't let the prince run!", "Get him!", "Nowhere to hide, Zaza!", "The Opps don't quit!"],
    attacking: ["For Aubrey!", "Hah!", "Down, prince!", "Take that, Zaza!"],
    hurt: ["Argh!", "Lucky shot!", "He fights back?!"],
    provoked: ["Oh, now you've done it!", "Big mistake, prince!"],
    gaveUp: ["Aubrey will hear about this!", "We'll find you again!"],
    defeated: ["Aubrey... was right about you...", "Ugh... not... worth it..."],
  },
  /** King Doobie's soldiers. */
  royalGuard: {
    spotted: ["In the name of the king — halt!", "It's the traitor's son!", "Seize him!", "By order of King Doobie!"],
    chasing: ["Stop, in the king's name!", "He's getting away!", "After him!", "Cut him off!"],
    attacking: ["For the crown!", "Yield!", "Hah!"],
    hurt: ["Gah!", "He's strong!", "Hold the line!"],
    provoked: ["You'll hang for that!", "Assaulting the king's men?!"],
    gaveUp: ["Report it to the captain...", "He's too fast..."],
    defeated: ["For... the crown...", "The king... will hear..."],
  },
} satisfies Record<string, VoiceLines>;

export type VoiceId = keyof typeof VOICES;

/**
 * Timing per moment: `cooldown` is how long the same speaker must wait
 * before saying something for that moment again, `seconds` how long the
 * bubble stays up.
 */
export const BARK_TIMING: Record<BarkTrigger, { cooldown: number; seconds: number }> = {
  spotted: { cooldown: 12, seconds: 2.6 },
  chasing: { cooldown: 5, seconds: 2.2 },
  attacking: { cooldown: 6, seconds: 1.6 },
  hurt: { cooldown: 5, seconds: 1.5 },
  provoked: { cooldown: 12, seconds: 2.2 },
  gaveUp: { cooldown: 15, seconds: 2.4 },
  defeated: { cooldown: 0, seconds: 2.2 },
};
