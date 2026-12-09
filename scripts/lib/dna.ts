// The 60 sub-attributes in their six categories, as Football Reborn's editor defines them (copied from its editor/src/fields/dna.ts).
export type Attr = [string, string, string]

export const TECHNICAL: Attr[] = [
  ['ballControl', 'Ball Control', 'First touch; receiving, cushioning and shielding the ball.'],
  ['dribbling', 'Dribbling', 'Running with the ball and beating opponents.'],
  ['finishing', 'Finishing', 'Converting chances near goal (instinct, composure in front of goal).'],
  ['longShots', 'Long Shots', 'Shooting from distance — power and accuracy.'],
  ['shortPassing', 'Short Passing', 'Accuracy of short and medium passing.'],
  ['longPassing', 'Long Passing', 'Long balls, through-balls and switches of play.'],
  ['crossing', 'Crossing', 'Quality of delivery from wide areas.'],
  ['heading', 'Heading', 'Heading technique and accuracy on the ball.'],
  ['tackling', 'Tackling', 'Standing tackles — timing and cleanliness.'],
  ['sliding', 'Sliding', 'Slide-tackle execution.'],
]
export const PHYSICAL: Attr[] = [
  ['pace', 'Pace', 'Top sprinting speed.'],
  ['acceleration', 'Acceleration', 'How quickly they reach top speed (burst).'],
  ['agility', 'Agility', 'Quickness changing direction.'],
  ['balance', 'Balance', 'Staying on their feet under contact; body control.'],
  ['strength', 'Strength', 'Power exerted in physical duels.'],
  ['stamina', 'Stamina', 'Endurance over 90+ minutes.'],
  ['elevation', 'Elevation', 'How high they get in the air (leap + reach).'],
  ['reactions', 'Reactions', 'Speed of physical reaction to events.'],
  ['flexibility', 'Flexibility', 'Suppleness / range of motion.'],
  ['robustness', 'Robustness', 'How much contact the body absorbs and how it holds up over a season.'],
]
export const MENTAL: Attr[] = [
  ['composure', 'Composure', 'Staying cool in the moment, on the ball — including the big chance / the penalty kick itself.'],
  ['workRate', 'Work Rate', 'Effort and willingness to run / cover ground.'],
  ['leadership', 'Leadership', 'Driving and organising teammates.'],
  ['flair', 'Flair', 'Creativity; unconventional, spectacular play.'],
  ['determination', 'Determination', 'Will to win; never giving up.'],
  ['aggression', 'Aggression', 'Intensity and bite in duels.'],
  ['bravery', 'Bravery', 'Physical courage to go where it hurts.'],
  ['stability', 'Stability', 'Emotional steadiness / even temperament.'],
  ['concentration', 'Concentration', 'Staying switched on / focused for the full 90 — avoiding lapses.'],
  ['thinkingSpeed', 'Thinking Speed', 'How fast they read the game and decide.'],
]
export const TACTICAL: Attr[] = [
  ['positioning', 'Positioning', 'Correct base position for the role (off the ball).'],
  ['marking', 'Marking', 'Man-marking; staying with an opponent.'],
  ['offTheBall', 'Off-the-Ball', 'Attacking movement to find space.'],
  ['anticipation', 'Anticipation', 'Reading the next action (interceptions, runs).'],
  ['vision', 'Vision', 'Seeing the picture / the pass.'],
  ['decisions', 'Decision-Making', 'Quality of in-game choices on the ball — pass / shoot / dribble.'],
  ['communication', 'Communication', 'Organising and talking to teammates.'],
  ['gameReading', 'Game Reading', 'Tactical IQ: understanding systems and situations.'],
  ['tacticalDiscipline', 'Tactical Discipline', 'Sticking to the role / team system.'],
  ['gameManagement', 'Game Management', 'Reading and managing the moment / the scoreline.'],
]
export const GOALKEEPING: Attr[] = [
  ['reflexes', 'Reflexes', 'Instant reaction saves on the line.'],
  ['shotStopping', 'Shot-Stopping', 'Getting across and saving shots (technique, spread).'],
  ['handling', 'Handling', 'Catching cleanly rather than spilling.'],
  ['parrying', 'Parrying', 'Deflecting to a safe area when not holding.'],
  ['aerialCommand', 'Aerial Command', 'Dominating the box; claiming crosses.'],
  ['oneOnOnes', 'One-on-Ones', 'Closing down and saving one-on-ones.'],
  ['gkPositioning', 'Positioning (GK)', 'Angles and positioning between the posts.'],
  ['distribution', 'Distribution', 'Kicking and throwing — range and accuracy.'],
  ['sweeping', 'Sweeping', 'Rushing out / sweeping behind the defence.'],
  ['penaltySaving', 'Penalty Saving', 'Reading and saving penalties.'],
]
export const INTANGIBLES: Attr[] = [
  ['naturalFitness', 'Natural Fitness', 'Recovery and how fitness holds up over the years.'],
  ['professionalism', 'Professionalism', 'Dedication, training, off-pitch care.'],
  ['versatility', 'Versatility', 'Ability to play multiple roles / positions.'],
  ['adaptability', 'Adaptability', 'Adjusting to new environments, leagues, tactics.'],
  ['injuryResistance', 'Injury Resistance', 'Resistance to injuries.'],
  ['sportsmanship', 'Sportsmanship', 'Fair play; discipline.'],
  ['roleLearning', 'Role Learning', 'How quickly they learn new tactical roles.'],
  ['consistency', 'Consistency', 'Steady level of performance week to week.'],
  ['ambition', 'Ambition', 'Hunger; drive to improve and win.'],
  ['bigGameTemperament', 'Big-Game Temperament', 'Rising to the OCCASION of important matches (finals, derbies, title runs) — arriving mentally ready and playing to one’s level on the big stage. The in-moment kick/chance is Composure, not this.'],
]

// Each visible macro-area is the AVERAGE of its 10 sub-attributes (the source of truth). 6 categories.
export const CATEGORY_GROUPS: Record<string, string[]> = {
  technical: TECHNICAL.map((a) => a[0]),
  physical: PHYSICAL.map((a) => a[0]),
  mental: MENTAL.map((a) => a[0]),
  tactical: TACTICAL.map((a) => a[0]),
  goalkeeping: GOALKEEPING.map((a) => a[0]),
  intangibles: INTANGIBLES.map((a) => a[0]),
}
export const CATEGORIES = Object.keys(CATEGORY_GROUPS) // the 6
export const SUBATTRIBUTES: string[] = Object.values(CATEGORY_GROUPS).flat() // the 60
// key → {label, description} for the editor tooltips + the rater glossary.
export const ATTR_DEFS: Record<string, { label: string; description: string }> = Object.fromEntries(
  [...TECHNICAL, ...PHYSICAL, ...MENTAL, ...TACTICAL, ...GOALKEEPING, ...INTANGIBLES].map(([k, l, d]) => [k, { label: l, description: d }]),
)
