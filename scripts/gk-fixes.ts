// Attribute corrections for players known for a particular skill, on the 14-level grid (M-GK-1, M-GK-3). A value is only ever
// raised: the entries below are the ones the English Wikipedia article documents. The three-star ceiling on a goalkeeper's
// technical attributes is gone, so a keeper who takes free kicks and penalties, scores many goals or plays like a midfielder is
// rated on the outfield scale for it. Usage: node scripts/gk-fixes.ts [--apply]
import { args, commit, readAlmanac, type Change } from './lib/almanac.ts'

const FIXES: Record<string, Record<string, number>> = {
  // keepers in front of goal
  'ceni-1973': { longShots: 232, finishing: 194 }, // 129 goals, nearly all from free kicks and penalties, the most of any keeper
  'chilavert-1965': { longShots: 232, finishing: 175 }, // 67 goals, free-kick specialist who took penalties, practised 80 to 120 free kicks after training
  'higuita-1966': { longShots: 156, finishing: 118, dribbling: 156, ballControl: 137, shortPassing: 118, longPassing: 99 }, // 41 goals, direct free kicks and penalties; dribbled out of his area
  'butt-1974': { finishing: 175, longShots: 99 }, // known for taking penalties, 26 Bundesliga goals
  'ivankov-1975': { finishing: 156, longShots: 61 }, // 42 goals, sixth-highest scoring keeper, mostly penalties
  'jorge-campos-1966': { finishing: 137, longShots: 80 }, // 38 goals, 14 in his first season; plays outside his area as a sweeper-keeper
  'sebastian-viera-1983': { longShots: 137, finishing: 99 }, // 11 league goals from free kicks, the most in his league
  'perez-1986': { finishing: 118 }, // 12 goals at Godoy Cruz, most from penalties
  'dudamel-1973': { longShots: 118 }, // scored a direct free kick against Argentina in a World Cup qualifier
  'vanja-milinkovic-savic-1997': { longShots: 99, finishing: 80 }, // takes penalties and free kicks
  // keepers with the feet of an outfielder
  'ederson-1993': { shortPassing: 175, longPassing: 213, ballControl: 156, dribbling: 80 }, // "the best goalkeeper in the world with his feet", a playmaker in the media
  'neuer-1986': { shortPassing: 156, longPassing: 175, ballControl: 137, dribbling: 80 }, // the revolutionary sweeper-keeper, long accurate kicks into the opponent's half
  'ter-stegen-1992': { shortPassing: 175, longPassing: 156, ballControl: 156, dribbling: 61 }, // known for reflexes, passing and ball-playing; control and accurate distribution
  'victor-valdes-1982': { shortPassing: 156, longPassing: 137, ballControl: 137, dribbling: 61 }, // vision, footwork, distribution, control and skill with the ball at his feet
  'bravo-1983': { shortPassing: 137, longPassing: 137, ballControl: 137 }, // control, distribution and skill with the ball at his feet, a playmaking keeper
  'barthez-1971': { shortPassing: 137, longPassing: 156, ballControl: 137 }, // exceptional with the ball at his feet, accurate left-foot distribution
  'van-der-sar-1970': { shortPassing: 137, longPassing: 137, ballControl: 118 }, // skill with the ball at his feet, accurate distribution with either foot
  'schmeichel-1963': { shortPassing: 99, longPassing: 118, ballControl: 99 }, // adept with the ball at his feet, long accurate distribution
  'pepe-reina-1982': { shortPassing: 118, longPassing: 137, ballControl: 118 }, // distribution, ball skills and technique
  'alisson-1992': { shortPassing: 118, longPassing: 118, ballControl: 99 }, // models himself on Valdes and Neuer, plays out from the back
  'andre-onana-1996': { shortPassing: 118, longPassing: 137, ballControl: 99 }, // sweeper-keeper with strong distribution
  'raya-1995': { shortPassing: 118, longPassing: 118, ballControl: 118 }, // adept with the ball at his feet, attempted 300 more passes than any other keeper in his league
  'mads-hermansen-2000': { shortPassing: 118, longPassing: 118, ballControl: 99 }, // renowned for his ball-playing skills
  'jan-jongbloed-1940': { shortPassing: 99, longPassing: 80, ballControl: 99 }, // pioneer of the sweeper-keeper in Total Football
  'ospina-1988': { shortPassing: 99, longPassing: 118, ballControl: 99 }, // technical ability with his feet, accurate throws and distribution
  'mandanda-1985': { shortPassing: 99, longPassing: 99, ballControl: 99 }, // composed in possession, sweeper-keeper
  'mike-maignan-1995': { shortPassing: 99, longPassing: 99, ballControl: 99 }, // ability with the ball at his feet, sweeper-keeper
  'simon-1997': { shortPassing: 99, longPassing: 99, ballControl: 80 }, // comfortable with the ball at his feet, sweeper-keeper
  'dean-henderson-1997': { shortPassing: 99, longPassing: 99, ballControl: 99 }, // known for his distribution with hands and feet
  'safonov-1999': { shortPassing: 99, longPassing: 99, ballControl: 80 }, // his manager likes that he can play with his feet
  'gregori-1965': { shortPassing: 99, ballControl: 80 }, // stood out for his quality with his feet
  // outfield free-kick specialists
  'mihajlovic-1969': { longShots: 250 }, // among the best free-kick takers of all time, Serie A record of 28 free-kick goals
  'zico-1953': { longShots: 250 }, // most direct free kicks in history by one estimate, 62 verified in official games
  'beckham-1975': { longShots: 232 }, // one of the greatest set-piece specialists of all time
  'pjanic-1990': { longShots: 232 }, // cited as one of the greatest free-kick takers of all time
  // outfield players whose own text names a skill the stored value did not support: at least 4.0 stars (137)
  'angel-maria-1950': { finishing: 137 }, // clinical finishing
  'caetano-1938': { dribbling: 137 }, // known for dribbling
  'hassmann-1910': { crossing: 137 }, // crossing accuracy
  'yanez-1961': { crossing: 137 }, // dribbling and crossing
  'cilloniz-1910': { dribbling: 137, crossing: 137 }, // dribbling and crossing
  'chu-yung-kwang-1931': { dribbling: 137 }, // creative dribbling
  'gabriel-alonso-1923': { crossing: 137 }, // overlapping runs and crossing
  'ryerson-1997': { crossing: 137 }, // known for his crossing ability
  'morley-1954': { heading: 137 }, // aerial ability
  'oduro-1985': { heading: 137 }, // aerial dominance
  'husin-1972': { longShots: 137 }, // long-range shots
  'beer-1946': { longShots: 137 }, // set-piece mastery
  'granados-1985': { longShots: 137 }, // set-piece mastery
  // checked against what Sonar Pro names as the best of all time at a skill, each kept only where the article states it
  'le-tissier-1968': { finishing: 213, longShots: 194 }, // 47 penalties from 48, one of the greatest from the spot; known for his ball striking
  'carioca-1971': { longShots: 232 }, // one of the greatest free-kick takers of all time, "Angel's Foot"
  'sangare-1997': { longShots: 213 }, // a shot measured at 170 km/h, one of the most powerful in recorded football
  'steven-reid-1981': { longShots: 213 }, // a reputation for phenomenal long-range shooting
  'martins-1984': { longShots: 213 }, // a strike clocked at 135 km/h, the ninth hardest recorded
  'hirst-1967': { longShots: 194 }, // a reputation for scoring long-range goals
  'traore-1996': { pace: 232, acceleration: 213 }, // known for his exceptional running speed and rapid acceleration
  'ferguson-1971': { heading: 213 }, // the first hat-trick of headers in the Premier League; aerial threat
  'kargus-1952': { penaltySaving: 213 }, // nicknamed "penalty killer" for his ability to save penalties
  'david-james-1970': { penaltySaving: 213 }, // the Premier League record for penalties saved (13)
  'lawrence-1940': { sweeping: 175 }, // credited as one of the first sweeper-keepers
  'ballotta-1964': { finishing: 80, longShots: 42 }, // a keeper who scored 29 goals as an amateur forward at 44 (24 in 37 games for Calcara Samoggia, then 5, four from the spot)
  'madeley-1944': { versatility: 250 }, // the utility player: played in every line for Leeds and was picked ahead of specialists
}
// Values set back where the article documents less than a first pass gave
const SET: Record<string, Record<string, number>> = {
  'jorge-campos-1966': { dribbling: 118, ballControl: 99, shortPassing: 61, longPassing: 42 },
}
const GRID = [7, 23, 42, 61, 80, 99, 118, 137, 156, 175, 194, 213, 232, 250]
const { flags } = args()
const almanac = readAlmanac()
const changes: Change[] = []
for (const id of new Set([...Object.keys(FIXES), ...Object.keys(SET)])) {
  const fix = FIXES[id] ?? {}
  const p = structuredClone(almanac.people.get(id))
  if (!p?.player) { console.error(`missing: ${id}`); continue }
  let touched = 0
  for (const [attr, v] of Object.entries(fix)) {
    if (!GRID.includes(v)) throw new Error(`${id} ${attr}=${v} is off the grid`)
    const group = ['technical', 'physical', 'goalkeeping', 'intangibles'].find((g) => attr in p.player.attributes[g])
    if (!group) { console.error(`${id}: no ${attr}`); continue }
    const was = p.player.attributes[group][attr]
    if (was >= v) continue
    console.log(`${id} ${attr} ${was} -> ${v}`)
    p.player.attributes[group][attr] = v
    touched++
  }
  for (const [attr, v] of Object.entries(SET[id] ?? {})) {
    const group = ['technical', 'physical', 'goalkeeping', 'intangibles'].find((g) => attr in p.player.attributes[g])!
    if (p.player.attributes[group][attr] === v) continue
    console.log(`${id} ${attr} ${p.player.attributes[group][attr]} -> ${v} (set back)`)
    p.player.attributes[group][attr] = v
    touched++
  }
  if (touched) changes.push({ kind: 'person', id, doc: p })
}
console.log(`${changes.length} people to change`)
if (flags.has('apply')) process.exit((await commit(changes)) ? 0 : 1)
