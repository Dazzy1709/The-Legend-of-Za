// src/content/animations/humanoidAnimations.ts
// The shared humanoid animation library: every clip any character can
// play, and its source file in assets-src/animations/humanoid/. Clips are
// Mixamo animations retargeted onto whichever skin plays them, so one
// clip works for every character. The game loads them a pack at a time
// (public/assets/animations/humanoid/<pack>.glb, built by
// `npm run animations`): a handful of downloads rather than one per
// clip. To add one: drop the .glb in that folder, add its name to
// HumanoidAnimation, its file below (and its pack in animationPack), and
// rebuild the packs.

export type HumanoidAnimation =
  | "swordDraw"
  | "swordSheath"
  | "idle"
  | "walkForward"
  /** The people in the streets' own walks: one to each kind of person, and a happy one for some of them (see CrowdManager). */
  | "npcWalkMale"
  | "npcWalkFemale"
  | "npcWalkOldman"
  | "npcWalkHappy"
  | "walkBackward"
  | "running"
  | "runningBackward"
  | "jumping"
  | "jumpingForward"
  | "jumpingBackward"
  | "jumpingIdle"
  | "pistolIdle"
  | "pistolAiming"
  | "pistolStrafeLeft"
  | "pistolStrafeRight"
  | "pistolStrafeForward"
  | "pistolStrafeBackward"
  | "pistolRun"
  | "shooting"
  | "meleeAttackDownward"
  | "flyingBackDeath"
  | "meleeAttackHorizontal"
  | "meleeAttack360"
  | "meleeShieldSlash"
  | "meleeRunJumpAttack"
  | "playerWalk"
  | "swordBlockRaise"
  | "swordBlockHold"
  | "swordBlockLower"
  | "torchIdle"
  | "torchWalkBack"
  | "torchWalkLeft"
  | "torchWalkRight"
  | "torchWalk"
  | "talking1"
  | "talking2"
  | "talking3"
  | "talking4"
  | "cutsceneTalking2"
  | "cutsceneTalking3"
  | "cutsceneTalking4"
  | "cutsceneTalking5"
  | "cutsceneTalking6"
  | "cutsceneTalking7"
  | "cutsceneTalking8"
  | "cutsceneTalking9"
  | "cutsceneTalking10"
  | "cutsceneTalking11"
  | "cutsceneTalking12"
  | "cutsceneTalking13"
  | "cutsceneTalking14"
  | "reactAngry"
  | "reactAngry2"
  | "reactBad"
  | "reactExcited"
  | "reactCheering"
  | "reactUncomfortable"
  | "reactBow"
  | "reactPointing"
  | "reactPanicRun"
  | "reactConeDance"
  | "reactConeDeath"
  | "defeatSit"
  | "defeatFallBack"
  | "defeatWalkBack"
  | "defeatIdle"
  | "defeatGetUp"
  | "idle2"
  | "idle3"
  // New — all 8 verified as genuine, clean Mixamo animation-only GLBs
  // (65 bones each, no mesh, "Armature|mixamo.com|Layer0" clip), unlike
  // an earlier attempt with .fbx versions of some of these that needed
  // a lossy Assimp conversion; these load the same reliable way every
  // other clip here does.
  | "taunt"
  | "insult"
  | "hookPunch"
  | "punching"
  | "kipUp"
  | "injuredRun"
  | "enemyWalk"
  | "enemyRun"
  | "mutantWalk"
  | "mutantRun"
  | "mutantRoar"
  | "mutantSwipe"
  | "mutantPunch"
  | "mutantDying"
  | "mutantJump"
  | "mageIdle"
  | "mageWalk"
  | "mageRun"
  | "mageAttack"
  | "mageFlinch"
  | "mageShieldStart"
  | "mageShieldEnd"
  // (What Haze magic does to a foe: dragged in by the pull, thrown through the air by the push, up again after.)
  | "magePulled"
  | "mageThrown"
  | "mageStandUp"
  | "mageStrafeLeft"
  | "mageStrafeRight"
  | "fallingBackDeath"
  | "headHit"
  | "point"
  | "reload"
  // Riding the Budmobile: hopping on, the riding pose, hopping off.
  | "budMount"
  | "budHover"
  | "budDismount"
  /** The horse: climbing up onto its back, sitting it (one held pose), and getting down off it (see babylon/vehicles/Horse). */
  | "horseMount"
  | "horseSit"
  /** …sitting it with a blade drawn: the reins in the left hand, the blade held out to the right (sit_sword.fbx, a 4 s breathing loop). */
  | "horseSitSword"
  | "horseDismount"
  // King Doobie's sorcery: his five spells (ice, wind, fire, grass, lightning) and his long reel.
  | "doobieFreeze"
  | "doobieWind"
  | "doobieFire"
  | "doobieGrass"
  | "doobieLightning"
  | "doobieFlinch"
  // The Holy Royal Knights' heavy stride, the great sword held before them (their only gait: they never run).
  | "bigSwordWalk"
  // Clipper's own magic (once the skull in the Haze Cave has given it him): casting a spell, and the moment it's his.
  | "mageCast"
  | "mageUnlocked"
  /** Haze magic (Clipper's): the pull, the push, the float (crouch, leap, the air, the landing), the beam (raised, held, lowered). */
  | "magePull"
  | "magePush"
  | "mageFloat"
  | "mageFireball"
  | "mageBeam"
  /**
   * The player's footwork (Dark Souls-like): the dodge rolls (from standing or walking, and out of a sprint), the turns on the spot, the
   * stops, the about-turns on the move, and the fast run — their travel and turn read off them and played out by PlayerController
   * (see SkeletalCharacter.rootPath).
   */
  | "moveFrontFlip"
  | "moveRollStanding"
  | "moveRollSprinting"
  | "moveTurnLeft"
  | "moveTurnRight"
  | "moveStopWalking"
  | "moveStopRunning"
  | "moveChangeDirWalk"
  | "moveChangeDirRun"
  | "moveFastRun"
  | "moveStartWalking"
  /** The player's own walk ("Run Forward", a light run); everyone else keeps walkForward. */
  | "moveJog"
  /** The Stoners' own (blue Za demons): their walk and run, their taunt, their thrown punch and their slam (see combat/EnemyKits). */
  | "stonerWalk"
  | "stonerRun"
  | "stonerTaunt"
  | "stonerPunch"
  | "stonerSlam"
  | "stonerRankyaku"
  /** The King's archers': their run, crouched creep, strafes and walk back, the draw and the loose, the leap, kick and stab, the block, the fall. */
  | "archerRun"
  | "archerCrouch"
  | "archerStrafeLeft"
  | "archerStrafeRight"
  | "archerWalkBack"
  | "archerDraw"
  | "archerShoot"
  | "archerJump"
  | "archerMartelo"
  | "archerMmaKick"
  | "archerStab"
  | "archerBlock"
  | "archerDeath"
  /** The scenes' acting (nods, whispers, kneeling, sleeping…), the lesser mutants' moves, the townsfolk's chores — Mixamo, 2026-11.) */
  | "actNodYes"
  | "actNodThoughtful"
  | "actNodSarcastic"
  | "actShakeNo"
  | "actShakeAnnoyed"
  | "actShakeThoughtful"
  | "actShrug"
  | "actThinking"
  | "actLookAround"
  | "actLookNervous"
  | "actWhisper"
  | "actYell"
  | "actYellLong"
  | "actYellOut"
  | "actArguing"
  | "actDismiss"
  | "actAcknowledge"
  | "actAgree"
  | "actSigh"
  | "actSad"
  | "actRejected"
  | "actCrying"
  | "actLaughing"
  | "actSurprised"
  | "actTerrified"
  | "actDefeated"
  | "actWave"
  | "actSalute"
  | "actClap"
  | "actGreeting"
  | "actThankful"
  | "actBored"
  | "actHandRaise"
  | "actAngryGesture"
  | "actAngryPoint"
  | "actPointForward"
  | "actAsk"
  | "actConverse"
  | "actKneelDown"
  | "actKneelIdle"
  | "actKneelUp"
  | "actFormalBow"
  | "actPickUp"
  | "actExamine"
  | "actPraying"
  | "actWriting"
  | "actSmoking"
  | "actLightUp"
  | "actStab"
  | "actDyingKnees"
  | "actDyingGround"
  | "actDeath"
  | "actDeathForward"
  | "actKnockedOut"
  | "actInjuredIdle"
  | "actInjuredWalk"
  | "actInjuredStumble"
  | "actSleeping"
  | "actLyingAwake"
  | "actGetUp"
  | "actSitIdle"
  | "actSitTalk"
  | "actSitLaugh"
  | "actCarry"
  | "actCarried"
  | "actBoxIdle"
  | "actHoldWalk"
  | "actOpenDoor"
  | "actWalkInDoor"
  | "actThrow"
  | "actClimb"
  | "actDrinking"
  | "actDrunk"
  | "actKiss"
  | "actBlowKiss"
  | "actHandshakeA"
  | "actHandshakeB"
  | "actRally"
  | "mutantBreathingIdle"
  | "mutantStretchIdle"
  | "mutantFlex"
  | "mutantEagleJump"
  | "mutantJumpAttack"
  | "mutantTurnRight45"
  | "mutantTurnRight90"
  | "zombieIdle"
  | "zombieRun"
  | "zombiePunch"
  | "zombieAttack"
  | "zombieHeadbutt"
  | "zombieScream"
  | "zombieAgony"
  | "zombieCrawl"
  | "zombieStandUp"
  | "zombieDeath"
  | "zombieDying"
  | "chorePlant"
  | "chorePullPlant"
  | "choreDigSeeds"
  | "chorePickFruit"
  | "choreGather"
  | "choreWatering"
  | "choreHarvest"
  | "choreDigging"
  | "choreWheelbarrowWalk"
  | "choreWheelbarrowIdle"
  | "choreLean"
  | "choreLeanShoulder"
  | "choreOldManIdle"
  | "choreOldManWalk"
  | "choreBoxWalk";

export const HUMANOID_ANIMATION_FILES: Record<HumanoidAnimation, string> = {
  idle: "Idle.glb",
  walkForward: "Walking_Forward.glb",
  npcWalkMale: "Npc_Walk_Male.glb",
  npcWalkFemale: "Npc_Walk_Female.glb",
  npcWalkOldman: "Npc_Walk_Oldman.glb",
  npcWalkHappy: "Npc_Walk_Happy.glb",
  walkBackward: "Walking_Backward.glb",
  running: "Running.glb",
  runningBackward: "Running_Backward.glb",
  jumping: "Jumping_Forward.glb",
  jumpingForward: "Jumping_Forward.glb",
  jumpingBackward: "Jumping_Backward.glb",
  jumpingIdle: "Jumping_Idle.glb", // a jump from standing still: push-off to landing (trimmed from the download; see PlayerController)
  pistolIdle: "Pistol_Idle.glb",
  pistolAiming: "Pistol_Aiming.glb",
  pistolStrafeLeft: "Pistol_Strafe_Left.glb",
  pistolStrafeRight: "Pistol_Strafe_Right.glb",
  pistolStrafeForward: "Pistol_Strafe_Forward.glb",
  pistolStrafeBackward: "Pistol_Strafe_Backward.glb",
  pistolRun: "Pistol_Run.glb",
  shooting: "shooting.glb", // the real shot clip — aim, recoil, settle (Pistol_Aiming.glb is just the held aim pose, used by pistolAiming)
  taunt: "Taunt.glb",
  insult: "Insult.glb",
  hookPunch: "Hook_Punch.glb",
  // (Taking his blade out and putting it away — Mixamo's, played on his upper body, quick as GTA's: see PlayerController.startDraw.)
  swordDraw: "Sword_Draw.glb",
  swordSheath: "Sword_Sheath.glb",
  punching: "Punching.glb",
  kipUp: "Kip_Up.glb",
  injuredRun: "Injured_Run.glb",
  enemyWalk: "Enemy_Walk.glb", // the wild gangs' own swagger (EnemyManager's wild kinds; the plugs keep the player's walk)
  enemyRun: "Enemy_Run.glb",
  // The mutants' (see CombatConfig's mutant archetypes).
  mutantWalk: "Mutant_Walking.glb",
  mutantRun: "Mutant_Run.glb",
  mutantRoar: "Mutant_Roaring.glb",
  mutantSwipe: "Mutant_Swiping.glb",
  mutantPunch: "Mutant_Punch.glb",
  mutantDying: "Mutant_Dying.glb",
  mutantJump: "Mutant_Jump.glb",
  // The mages' (the hazers and moggers: see CombatConfig's `mage`).
  mageIdle: "Mage_Idle.glb",
  mageWalk: "Mage_Walk.glb",
  mageRun: "Mage_Run.glb",
  mageAttack: "Mage_Attack.glb",
  mageFlinch: "Mage_Flinch.glb",
  mageShieldStart: "Mage_ShieldStart.glb",
  mageShieldEnd: "Mage_ShieldEnd.glb",
  magePulled: "Mage_BeingPulled.glb",
  mageThrown: "Mage_Floating.glb",
  mageStandUp: "Mage_StandUp.glb",
  mageStrafeLeft: "Mage_StrafeLeft.glb",
  mageStrafeRight: "Mage_StrafeRight.glb",
  fallingBackDeath: "Falling_Back_Death.glb",
  headHit: "Head_Hit.glb",
  point: "Point.glb",
  reload: "Reloading.glb",
  budMount: "Bud_Mount.glb",
  budHover: "Hovering.glb",
  budDismount: "Bud_Dismount.glb",
  horseMount: "Horse_Mount.glb", // (climb.fbx: up a ledge about 1.5 m high — the horse's back — ending crouched on top, facing across it)
  horseSit: "Horse_Sit.glb", // (sit.fbx: astride, hands forward on the reins — a single frame)
  horseSitSword: "Horse_SitSword.glb", // (sit_sword.fbx — its Armature's ×0.01 and SwordSocket baked out: metres, the hips at the root)
  horseDismount: "Horse_Dismount.glb", // (down.fbx: from crouched up there, down to the ground a metre out)
  meleeAttackDownward: "Standing_Melee_Attack_Downward.glb",
  flyingBackDeath: "Flying_Back_Death.glb",
  meleeAttackHorizontal: "Melee_Attack_Standing_Horizontal.glb",
  meleeAttack360: "Melee_Attack_Standing_360.glb",
  torchIdle: "Torch_Idle.glb", // the Cherry Ember Staff held up like a torch: standing
  torchWalk: "Torch_Walk.glb", // …walking forward while it fires (the legs; the torch stance stays on the upper body)
  torchWalkBack: "Torch_Walk_Back.glb", // …backing away while it fires
  torchWalkLeft: "Torch_Walk_Left.glb", // …stepping to the left while it fires
  torchWalkRight: "Torch_Walk_Right.glb", // …stepping to the right while it fires
  // Blocking with a blade (or an axe, a hammer): up into the guard, holding it, and back down. (From SwordBlocking.fbx,
  // SwordBlockingStart.fbx — the held guard — and SwordBlockingEnd.fbx.)
  swordBlockRaise: "Sword_Block_Raise.glb",
  swordBlockHold: "Sword_Block_Hold.glb",
  swordBlockLower: "Sword_Block_Lower.glb",
  meleeRunJumpAttack: "Melee_Run_Jump_Attack.glb", // (the sprint attack: a couple of strides, a leap up and forward, and the blade slammed down — 2026-11-27)
  playerWalk: "Player_Walk.glb", // (the player's own walk — 2026-11-27; the others keep walkForward)
  meleeShieldSlash: "Sword_Shield_Slash.glb", // the combo's fourth hit: a spinning leap into a slash and a deep landing (its hips' travel taken out — PlayerController moves and lifts Clipper along it instead, see SWING_PATHS)
  // The heavy (two-handed) weapons' own set: their stance, walk and run, and the four blows of their chain (their travel taken out —
  // PlayerController moves Clipper along it, see SWING_PATHS).
  // Running with any other melee weapon (or a staff) in hand.
  talking1: "Talking1.glb",
  talking2: "Talking2.glb",
  talking3: "Talking3.glb",
  cutsceneTalking2: "Cutscene_Talking2.glb",
  cutsceneTalking3: "Cutscene_Talking3.glb",
  cutsceneTalking4: "Cutscene_Talking4.glb",
  cutsceneTalking5: "Cutscene_Talking5.glb",
  cutsceneTalking6: "Cutscene_Talking6.glb",
  cutsceneTalking7: "Cutscene_Talking7.glb",
  cutsceneTalking8: "Cutscene_Talking8.glb",
  cutsceneTalking9: "Cutscene_Talking9.glb",
  cutsceneTalking10: "Cutscene_Talking10.glb",
  cutsceneTalking11: "Cutscene_Talking11.glb",
  cutsceneTalking12: "Cutscene_Talking12.glb",
  cutsceneTalking13: "Cutscene_Talking13.glb",
  cutsceneTalking14: "Cutscene_Talking14.glb",
  reactAngry: "React_Angry.glb",
  reactAngry2: "React_Angry2.glb",
  reactBad: "React_Bad.glb",
  reactExcited: "React_Excited.glb",
  reactCheering: "React_Cheering.glb",
  reactUncomfortable: "React_Uncomfortable.glb",
  reactBow: "React_Bow.glb",
  reactPointing: "React_Pointing.glb",
  reactPanicRun: "React_PanicRun.glb",
  reactConeDance: "React_ConeDance.glb",
  reactConeDeath: "React_ConeDeath.glb",
  defeatSit: "Defeat_Sit.glb",
  defeatFallBack: "Defeat_FallBack.glb",
  defeatWalkBack: "Defeat_WalkBack.glb",
  defeatIdle: "Defeat_Idle.glb",
  defeatGetUp: "Defeat_GetUp.glb",
  talking4: "Talking_Casual.glb", // townspeople chatting: the third of their talking clips (with talking1 and talking2)
  idle2: "Idle_Standing_2.glb", // townspeople standing about, by turns with idle3
  idle3: "Idle_Standing_3.glb",
  doobieFreeze: "Doobie_Freeze.glb",
  doobieWind: "Doobie_Wind.glb",
  doobieFire: "Doobie_Fire.glb",
  doobieGrass: "Doobie_Grass.glb",
  doobieLightning: "Doobie_Lightning.glb",
  doobieFlinch: "Doobie_Flinch.glb",
  bigSwordWalk: "BigSword_Walk.glb",
  mageCast: "Mage_UserCast.glb",
  mageUnlocked: "Mage_Unlocked.glb",
  magePull: "Mage_Pull.glb",
  magePush: "Mage_Push.glb",
  mageFloat: "Mage_Float.glb",
  mageFireball: "Mage_Fireball.glb",
  mageBeam: "Mage_Beam.glb",
  moveFrontFlip: "Move_FrontFlip.glb", // (the double jump: up off the air, a front flip, and down)
  moveRollStanding: "Move_Roll_Standing.glb",
  moveRollSprinting: "Move_Roll_Sprinting.glb",
  moveTurnLeft: "Move_Turn_Left.glb",
  moveTurnRight: "Move_Turn_Right.glb",
  moveStopWalking: "Move_Stop_Walking.glb",
  moveStopRunning: "Move_Stop_Running.glb",
  moveChangeDirWalk: "Move_ChangeDirection_Walk.glb",
  moveChangeDirRun: "Move_ChangeDirection_Run.glb",
  moveFastRun: "Move_Fast_Run.glb",
  moveStartWalking: "Move_Start_Walking.glb",
  moveJog: "Move_Run_Forward.glb",
  stonerWalk: "Stoner_Walk.glb",
  stonerRun: "Stoner_Run.glb",
  stonerTaunt: "Stoner_Taunt.glb",
  stonerPunch: "Stoner_PunchNormal.glb",
  stonerSlam: "Stoner_PunchAttack.glb",
  stonerRankyaku: "Stoner_Rankyaku.glb",
  archerRun: "Archer_Run.glb",
  archerCrouch: "Archer_Crouch.glb",
  archerStrafeLeft: "Archer_StrafeLeft.glb",
  archerStrafeRight: "Archer_StrafeRight.glb",
  archerWalkBack: "Archer_WalkBack.glb",
  archerDraw: "Archer_DrawArrow.glb",
  archerShoot: "Archer_ShootArrow.glb",
  archerJump: "Archer_Jump.glb",
  archerMartelo: "Archer_Martelo.glb",
  archerMmaKick: "Archer_MmaKick.glb",
  archerStab: "Archer_Stab.glb",
  archerBlock: "Archer_Block.glb",
  archerDeath: "Archer_Death.glb",
  actNodYes: "Act_NodYes.glb",
  actNodThoughtful: "Act_NodThoughtful.glb",
  actNodSarcastic: "Act_NodSarcastic.glb",
  actShakeNo: "Act_ShakeNo.glb",
  actShakeAnnoyed: "Act_ShakeAnnoyed.glb",
  actShakeThoughtful: "Act_ShakeThoughtful.glb",
  actShrug: "Act_Shrug.glb",
  actThinking: "Act_Thinking.glb",
  actLookAround: "Act_LookAround.glb",
  actLookNervous: "Act_LookNervous.glb",
  actWhisper: "Act_Whisper.glb",
  actYell: "Act_Yell.glb",
  actYellLong: "Act_YellLong.glb",
  actYellOut: "Act_YellOut.glb",
  actArguing: "Act_Arguing.glb",
  actDismiss: "Act_Dismiss.glb",
  actAcknowledge: "Act_Acknowledge.glb",
  actAgree: "Act_Agree.glb",
  actSigh: "Act_Sigh.glb",
  actSad: "Act_Sad.glb",
  actRejected: "Act_Rejected.glb",
  actCrying: "Act_Crying.glb",
  actLaughing: "Act_Laughing.glb",
  actSurprised: "Act_Surprised.glb",
  actTerrified: "Act_Terrified.glb",
  actDefeated: "Act_Defeated.glb",
  actWave: "Act_Wave.glb",
  actSalute: "Act_Salute.glb",
  actClap: "Act_Clap.glb",
  actGreeting: "Act_Greeting.glb",
  actThankful: "Act_Thankful.glb",
  actBored: "Act_Bored.glb",
  actHandRaise: "Act_HandRaise.glb",
  actAngryGesture: "Act_AngryGesture.glb",
  actAngryPoint: "Act_AngryPoint.glb",
  actPointForward: "Act_PointForward.glb",
  actAsk: "Act_Ask.glb",
  actConverse: "Act_Converse.glb",
  actKneelDown: "Act_KneelDown.glb",
  actKneelIdle: "Act_KneelIdle.glb",
  actKneelUp: "Act_KneelUp.glb",
  actFormalBow: "Act_FormalBow.glb",
  actPickUp: "Act_PickUp.glb",
  actExamine: "Act_Examine.glb",
  actPraying: "Act_Praying.glb",
  actWriting: "Act_Writing.glb",
  actSmoking: "Act_Smoking.glb",
  actLightUp: "Act_LightUp.glb",
  actStab: "Act_Stab.glb",
  actDyingKnees: "Act_DyingKnees.glb",
  actDyingGround: "Act_DyingGround.glb",
  actDeath: "Act_Death.glb",
  actDeathForward: "Act_DeathForward.glb",
  actKnockedOut: "Act_KnockedOut.glb",
  actInjuredIdle: "Act_InjuredIdle.glb",
  actInjuredWalk: "Act_InjuredWalk.glb",
  actInjuredStumble: "Act_InjuredStumble.glb",
  actSleeping: "Act_Sleeping.glb",
  actLyingAwake: "Act_LyingAwake.glb",
  actGetUp: "Act_GetUp.glb",
  actSitIdle: "Act_SitIdle.glb",
  actSitTalk: "Act_SitTalk.glb",
  actSitLaugh: "Act_SitLaugh.glb",
  actCarry: "Act_Carry.glb",
  actCarried: "Act_Carried.glb",
  actBoxIdle: "Act_BoxIdle.glb",
  actHoldWalk: "Act_HoldWalk.glb",
  actOpenDoor: "Act_OpenDoor.glb",
  actWalkInDoor: "Act_WalkInDoor.glb",
  actThrow: "Act_Throw.glb",
  actClimb: "Act_Climb.glb",
  actDrinking: "Act_Drinking.glb",
  actDrunk: "Act_Drunk.glb",
  actKiss: "Act_Kiss.glb",
  actBlowKiss: "Act_BlowKiss.glb",
  actHandshakeA: "Act_HandshakeA.glb",
  actHandshakeB: "Act_HandshakeB.glb",
  actRally: "Act_Rally.glb",
  mutantBreathingIdle: "Mutant_BreathingIdle.glb",
  mutantStretchIdle: "Mutant_StretchIdle.glb",
  mutantFlex: "Mutant_Flex.glb",
  mutantEagleJump: "Mutant_EagleJump.glb",
  mutantJumpAttack: "Mutant_JumpAttack.glb",
  mutantTurnRight45: "Mutant_TurnRight45.glb",
  mutantTurnRight90: "Mutant_TurnRight90.glb",
  zombieIdle: "Zombie_Idle.glb",
  zombieRun: "Zombie_Run.glb",
  zombiePunch: "Zombie_Punch.glb",
  zombieAttack: "Zombie_Attack.glb",
  zombieHeadbutt: "Zombie_Headbutt.glb",
  zombieScream: "Zombie_Scream.glb",
  zombieAgony: "Zombie_Agony.glb",
  zombieCrawl: "Zombie_Crawl.glb",
  zombieStandUp: "Zombie_StandUp.glb",
  zombieDeath: "Zombie_Death.glb",
  zombieDying: "Zombie_Dying.glb",
  chorePlant: "Chore_Plant.glb",
  chorePullPlant: "Chore_PullPlant.glb",
  choreDigSeeds: "Chore_DigSeeds.glb",
  chorePickFruit: "Chore_PickFruit.glb",
  choreGather: "Chore_Gather.glb",
  choreWatering: "Chore_Watering.glb",
  choreHarvest: "Chore_Harvest.glb",
  choreDigging: "Chore_Digging.glb",
  choreWheelbarrowWalk: "Chore_WheelbarrowWalk.glb",
  choreWheelbarrowIdle: "Chore_WheelbarrowIdle.glb",
  choreLean: "Chore_Lean.glb",
  choreLeanShoulder: "Chore_LeanShoulder.glb",
  choreOldManIdle: "Chore_OldManIdle.glb",
  choreOldManWalk: "Chore_OldManWalk.glb",
  choreBoxWalk: "Chore_BoxWalk.glb",
};

/**
 * The packs the clips are bundled into, by what needs them: everybody's
 * moves first (loaded with the world), the rest as the first one who
 * needs them turns up — and fetched in the background after loading.
 */
export type AnimationPack = "core" | "mutant" | "mage" | "ranged" | "bud" | "doobie" | "moves" | "stoner" | "archer" | "scene" | "people" | "gestures" | "acting" | "zombie" | "chores";
export const ANIMATION_PACKS: readonly AnimationPack[] = ["core", "mutant", "mage", "ranged", "bud", "doobie", "moves", "stoner", "archer", "scene", "people", "gestures", "acting", "zombie", "chores"];

const PACK_PREFIXES: [string, AnimationPack][] = [
  ["npcWalk", "people"],
  // (The scenes' acting, the lesser mutants, the townsfolk's work — each its own pack, loaded only by what plays it.)
  ["act", "acting"],
  ["zombie", "zombie"],
  ["chore", "chores"],
  ["mutant", "mutant"],
  ["mage", "mage"],
  ["pistol", "ranged"],
  ["torch", "ranged"],
  ["bud", "bud"],
  ["horse", "bud"], // (the riding clips, the Budmobile's and the horse's, in one pack)
  ["doobie", "doobie"],
  ["move", "moves"],
  ["stoner", "stoner"],
  ["archer", "archer"],
  // (Only the scenes play these: talking, reacting, beaten — loaded with the scene that wants them.)
  ["cutscene", "scene"],
  ["react", "scene"],
  ["defeat", "scene"],
];
/**
 * The gestures a scene's speakers act their lines out with, and the listeners react with (see babylon/cutscenes/CutsceneActors'
 * gestureFor): a small pack of their own, loaded by any scene with lines — the rest of the acting (kneeling, dying, sleeping…) only by
 * the scenes that use it.
 */
export const LINE_GESTURES: readonly HumanoidAnimation[] = [
  "actWhisper", "actLaughing", "actCrying", "actTerrified", "actYell", "actYellOut", "actAngryPoint", "actAngryGesture", "actArguing",
  "actShakeNo", "actShakeAnnoyed", "actDismiss", "actNodYes", "actAgree", "actAcknowledge", "actThankful", "actGreeting", "actWave",
  "actShrug", "actSad", "actRejected", "actThinking", "actNodThoughtful", "actShakeThoughtful", "actPointForward", "actAsk",
  "actSurprised", "actLookNervous",
];
const LINE_GESTURE_SET = new Set<HumanoidAnimation>(LINE_GESTURES);

export function animationPack(name: HumanoidAnimation): AnimationPack {
  if (LINE_GESTURE_SET.has(name)) return "gestures";
  if (name === "shooting" || name === "reload") return "ranged";
  return PACK_PREFIXES.find(([prefix]) => name.startsWith(prefix))?.[1] ?? "core";
}

/** A clip's name inside its pack: its source file's (two names on one file share one clip). */
export function packedClipName(name: HumanoidAnimation): string {
  return HUMANOID_ANIMATION_FILES[name].replace(/\.glb$/, "");
}
