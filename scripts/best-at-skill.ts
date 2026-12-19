// A place among the 25 best of all time at a skill is worth at least 6.0 stars (213) in it (M-GK-5, decided by the operator 2026-12-19).
// The lists are Sonar Pro's answer (perplexity/sonar-pro, 2026-12-19) to "the 25 football players of all time widely regarded as the best at <skill>",
// names matched to the almanac by name and birth year; each id carries its rank in the list. `any` are the attributes that already satisfy the floor,
// `raise` the ones that are lifted when none of `any` reaches it. Usage: node scripts/best-at-skill.ts [--apply]
import { args, commit, readAlmanac, type Change } from './lib/almanac.ts'

const FLOOR = 213

// From rank 15 down, a player at 4.0 stars overall (137) is left out: that deep a list names too many who are not the best at the skill.
const DEEP_RANK = 15
const DEEP_STATURE = 137

// Reviewed one by one after the floor was proposed (2026-12-19). Left out where the reason Sonar gave is not the skill, or too thin to rest on.
const SKIP: Record<string, string> = {
  'carles-rexach-1947:sliding': 'named for reading danger, not for sliding tackles',
  'koeman-1963:sliding': 'named for anticipation and tackling; no sliding specialist',
  'dani-alves-1983:sliding': 'an attacking full-back; recovery work is not a sliding specialty',
  'parker-1980:sliding': 'one slide tackle in a compilation; his tackling already carries the reputation',
  'mbappe-1998:elevation': 'the reason given is his speed, not his jumping',
  'fabregas-1987:bravery': 'the broken-leg World Cup final story could not be confirmed',
  'christian-eriksen-1992:bravery': 'a return from cardiac arrest is courage off the pitch, not on it',
  'beckham-1975:bravery': 'playing through one injury; 5.5 stars already',
  'kerimoglu-1970:longShots': 'a 136 km/h strike is ordinary for a professional',
  'kazuyoshi-miura-1967:consistency': 'the reason given is longevity, which is natural fitness',
  'best-1946:crossing': 'generic wing play, no crossing evidence',
  'jairzinho-1944:crossing': 'direct runs, not deliveries',
  'best-1946:strength': 'the reason given is balance, not strength',
  'stanley-matthews-1915:strength': 'the reason given is balance and resilience',
  'souness-1953:balance': 'the reason given is his touch',
  'tostao-1947:longShots': 'remembered for set pieces in passing only',
  'finney-1922:longShots': 'remembered for set pieces in passing only',
  'lawrence-1940:distribution': 'an early sweeper-keeper: his sweeping is the skill, not his distribution',
  'stuy-1945:distribution': 'an early sweeper-keeper: his sweeping is the skill, not his distribution',
  'buffon-1978:distribution': 'best known for shot-stopping; the list entry is a courtesy',
  'buffon-1978:sweeping': 'best known for shot-stopping; the list entry is a courtesy',
  'schmeichel-1963:sweeping': 'his reputation is long throws and kicks, not sweeping',
  'jorge-campos-1966:distribution': 'his reputation is roaming outside the area, not distribution',
  'friedel-1971:oneOnOnes': 'generic reactions, no one-on-one evidence',
  'robert-green-1980:penaltySaving': 'nine Premier League saves, the weakest of the list',
  'mignolet-1988:penaltySaving': 'eight Premier League saves, the weakest of the list',
  'ramos-1986:finishing': 'a defender who takes penalties: finishing as a whole is already 5.5 stars',
  'keane-1971:longPassing': 'chiefly an all-round midfielder; long passing is one part',
}
// Set to a value other than the floor, with the reason.
const SET: Record<string, [number, string]> = {
  'zidane-1972:heading': [175, 'two famous headers in a final, but not an aerial specialist: one step up'],
  'hirst-1967:longShots': [213, 'a 1996 strike reported at 114 mph, the hardest reliably recorded'],
  'en-nesyri-1997:elevation': [232, 'a 2.78 m headed goal at the 2022 World Cup, among the highest measured match jumps'],
  'ferguson-1971:elevation': [194, 'his aerial game is heading and height; the jump itself one step up'],
  'bedoya-1975:aggression': [232, 'football\'s most red-carded player, with 46 to 58 sendings-off'],
  'kuyt-1980:workRate': [232, 'third on the list, and his whole reputation is tireless running and pressing'],
  'jimmy-johnstone-1944:crossing': [175, 'famed for dribbling; the deliveries are part of it: one step up'],
  'pirlo-1979:finishing': [175, 'his penalty is the Panenka of Euro 2012, but his goal skill is the free kick: one step up'],
  'panenka-1948:finishing': [194, 'a midfielder famous for one kind of penalty: one step up'],
  'young-1985:versatility': [194, 'winger, wide midfielder and full-back on both sides: one step up'],
}

const LISTS: { skill: string; any: string[]; raise: string[]; ids: [string, number][] }[] = [
  { skill: 'acceleration', any: ['acceleration'], raise: ['acceleration'],
    ids: [['mbappe-1998', 1], ['messi-1987', 3], ['garrincha-1933', 4], ['pele-1940', 5], ['traore-1996', 6], ['thierry-henry-1977', 7], ['robben-1984', 8], ['best-1946', 9], ['cristiano-ronaldo-1985', 10], ['bale-1989', 11], ['vinicius-junior-2000', 12], ['mohamed-salah-1992', 13], ['hazard-1991', 14], ['davies-2000', 15], ['kaka-1982', 16], ['rivaldo-1972', 17], ['maradona-1960', 18], ['cruyff-1947', 19], ['stanley-matthews-1915', 20], ['romario-1966', 22], ['etoo-1981', 23], ['mane-1992', 24], ['yekini-1963', 25], ['ronaldo-1976', 2]] },
  { skill: 'aggression', any: ['aggression'], raise: ['aggression'],
    ids: [['bedoya-1975', 1], ['keane-1971', 2], ['ramos-1986', 3], ['montero-1971', 4], ['hunter-1943', 6], ['tommy-smith-1945', 7], ['ferguson-1971', 8], ['barton-1982', 9], ['gattuso-1978', 10], ['pepe-1983', 11], ['vieira-1976', 12], ['van-bommel-1977', 13], ['pablo-alfaro-1969', 15], ['felipe-melo-1983', 16], ['davids-1973', 17], ['marquez-1979', 18], ['pearce-1962', 19], ['billy-bremner-1942', 23], ['stoichkov-1966', 24], ['marco-tardelli-1954', 25]] },
  { skill: 'agility', any: ['agility'], raise: ['agility'],
    ids: [['messi-1987', 1], ['garrincha-1933', 2], ['maradona-1960', 3], ['best-1946', 4], ['neymar-1992', 5], ['ronaldinho-1980', 6], ['cruyff-1947', 7], ['pele-1940', 8], ['ronaldo-1976', 9], ['stanley-matthews-1915', 10], ['iniesta-1984', 11], ['hazard-1991', 12], ['eusebio-1942', 13], ['zidane-1972', 14], ['puskas-1927', 15], ['romario-1966', 16], ['zico-1953', 17], ['cristiano-ronaldo-1985', 18], ['baggio-1967', 19], ['okocha-1973', 20], ['rivellino-1946', 21], ['george-weah-1966', 22]] },
  { skill: 'assists', any: ['shortPassing', 'vision'], raise: ['vision'],
    ids: [['messi-1987', 1], ['pele-1940', 2], ['puskas-1927', 3], ['cruyff-1947', 4], ['maradona-1960', 5], ['thomas-muller-1989', 6], ['de-bruyne-1991', 7], ['suarez-1987', 8], ['angel-di-maria-1988', 9], ['cristiano-ronaldo-1985', 10], ['mesut-ozil-1988', 11], ['giggs-1973', 12], ['beckham-1975', 13], ['fabregas-1987', 14], ['neymar-1992', 15], ['xavi-1980', 16], ['iniesta-1984', 17], ['zidane-1972', 18], ['platini-1955', 19], ['pirlo-1979', 20], ['modric-1985', 21], ['figo-1972', 22], ['david-silva-1986', 23], ['dani-alves-1983', 24], ['juan-roman-riquelme-1978', 25]] },
  { skill: 'balance', any: ['balance'], raise: ['balance'],
    ids: [['maradona-1960', 1], ['messi-1987', 2], ['pele-1940', 3], ['iniesta-1984', 4], ['aguero-1988', 5], ['gascoigne-1967', 6], ['zidane-1972', 7], ['carrick-1981', 8], ['juan-roman-riquelme-1978', 9], ['mark-hughes-1963', 10], ['davids-1973', 11], ['toure-1983', 12], ['drogba-1978', 13], ['ibrahimovic-1981', 14], ['romelu-lukaku-1993', 15], ['erling-haaland-2000', 16], ['traore-1996', 17], ['van-dijk-1991', 18], ['souness-1953', 20], ['baggio-1967', 21], ['platini-1955', 22], ['ronaldinho-1980', 23], ['xavi-1980', 24], ['modric-1985', 25]] },
  { skill: 'big-games', any: ['bigGameTemperament'], raise: ['bigGameTemperament'],
    ids: [['messi-1987', 1], ['cristiano-ronaldo-1985', 2], ['pele-1940', 3], ['di-stefano-1926', 4], ['puskas-1927', 5], ['muller-1945', 6], ['zidane-1972', 8], ['mbappe-1998', 9], ['geoff-hurst-1941', 10], ['drogba-1978', 11], ['iniesta-1984', 12], ['rossi-1956', 13], ['maradona-1960', 14], ['eusebio-1942', 15], ['spencer-1937', 16], ['aboutrika-1978', 17], ['mario-gotze-1992', 18], ['zoltan-czibor-1929', 20], ['schiaffino-1925', 21], ['allan-simonsen-1952', 22], ['mario-mandzukic-1986', 23], ['charlton-1937', 24], ['baresi-1960', 25], ['ronaldo-1976', 7]] },
  { skill: 'bravery', any: ['bravery'], raise: ['bravery'],
    ids: [['butcher-1958', 2], ['pearce-1962', 4], ['kompany-1986', 5], ['beckenbauer-1945', 6], ['cech-1982', 7], ['maradona-1960', 8], ['pele-1940', 9], ['cristiano-ronaldo-1985', 10], ['beckham-1975', 11], ['ronaldo-1976', 12], ['fabregas-1987', 13], ['de-ligt-1999', 14], ['christian-eriksen-1992', 15], ['charlton-1937', 16], ['baresi-1960', 17], ['gattuso-1978', 18], ['keane-1971', 19], ['puyol-1978', 20], ['terry-1980', 21], ['wayne-rooney-1985', 22], ['drogba-1978', 23], ['smith-1980', 24]] },
  { skill: 'composure', any: ['composure'], raise: ['composure'],
    ids: [['pirlo-1979', 1], ['xavi-1980', 2], ['zidane-1972', 3], ['messi-1987', 4], ['pele-1940', 5], ['cruyff-1947', 6], ['totti-1976', 7], ['zico-1953', 8], ['platini-1955', 9], ['baresi-1960', 10], ['maldini-1968', 11], ['buffon-1978', 12], ['casillas-1981', 13], ['drogba-1978', 14], ['ramos-1986', 15], ['toure-1983', 16], ['cristiano-ronaldo-1985', 17], ['ibrahimovic-1981', 18], ['cantona-1966', 19], ['beckenbauer-1945', 20], ['charlton-1937', 21], ['puskas-1927', 22], ['eusebio-1942', 23], ['ronaldinho-1980', 24], ['neymar-1992', 25]] },
  { skill: 'consistency', any: ['consistency'], raise: ['consistency'],
    ids: [['cristiano-ronaldo-1985', 1], ['messi-1987', 2], ['peter-shilton-1949', 3], ['maldini-1968', 5], ['giggs-1973', 6], ['zanetti-1973', 7], ['ceni-1973', 8], ['kazuyoshi-miura-1967', 9], ['xavi-1980', 10], ['modric-1985', 11], ['buffon-1978', 12], ['casillas-1981', 13], ['dani-alves-1983', 14], ['iniesta-1984', 15], ['thomas-muller-1989', 16], ['lampard-1978', 17], ['zoff-1942', 19], ['stanley-matthews-1915', 20], ['banks-1937', 21], ['cruyff-1947', 22], ['baresi-1960', 23], ['cafu-1970', 24]] },
  { skill: 'control', any: ['ballControl'], raise: ['ballControl'],
    ids: [['ronaldinho-1980', 1], ['messi-1987', 2], ['bergkamp-1969', 3], ['zidane-1972', 4], ['maradona-1960', 5], ['cruyff-1947', 6], ['iniesta-1984', 7], ['berbatov-1981', 8], ['neymar-1992', 9], ['ibrahimovic-1981', 10], ['juan-roman-riquelme-1978', 11], ['mesut-ozil-1988', 12], ['mahrez-1991', 13], ['david-silva-1986', 14], ['pele-1940', 15], ['garrincha-1933', 16], ['puskas-1927', 17], ['di-stefano-1926', 18], ['stanley-matthews-1915', 19], ['didi-1928', 21], ['platini-1955', 22], ['ronaldo-1976', 23], ['baggio-1967', 24], ['modric-1985', 25]] },
  { skill: 'crossing', any: ['crossing'], raise: ['crossing'],
    ids: [['beckham-1975', 1], ['de-bruyne-1991', 2], ['giggs-1973', 3], ['figo-1972', 4], ['stanley-matthews-1915', 5], ['finney-1922', 6], ['cafu-1970', 7], ['brehme-1960', 8], ['alexander-arnold-1998', 9], ['roberto-carlos-1973', 10], ['arce-1971', 11], ['dzajic-1946', 12], ['garrincha-1933', 13], ['jimmy-johnstone-1944', 16], ['best-1946', 17], ['jairzinho-1944', 18], ['ginola-1967', 20], ['luisito-suarez-1935', 21], ['heighway-1947', 22], ['navas-1985', 23], ['angel-di-maria-1988', 24]] },
  { skill: 'dribbling', any: ['dribbling'], raise: ['dribbling'],
    ids: [['garrincha-1933', 1], ['maradona-1960', 2], ['messi-1987', 3], ['best-1946', 4], ['cruyff-1947', 5], ['ronaldinho-1980', 6], ['stanley-matthews-1915', 7], ['ronaldo-1976', 8], ['neymar-1992', 9], ['hazard-1991', 10], ['pele-1940', 11], ['zidane-1972', 12], ['rivellino-1946', 13], ['iniesta-1984', 14], ['cristiano-ronaldo-1985', 15], ['baggio-1967', 16], ['okocha-1973', 17], ['hagi-1965', 19], ['giggs-1973', 20], ['ribery-1983', 21], ['robben-1984', 22], ['mbappe-1998', 23], ['kaka-1982', 25]] },
  { skill: 'finishing', any: ['finishing'], raise: ['finishing'],
    ids: [['muller-1945', 1], ['cristiano-ronaldo-1985', 2], ['messi-1987', 3], ['pele-1940', 4], ['josef-bican-1913', 5], ['puskas-1927', 6], ['romario-1966', 7], ['lewandowski-1988', 8], ['eusebio-1942', 9], ['jimmy-greaves-1940', 11], ['hugo-sanchez-1958', 12], ['nordahl-1921', 13], ['batistuta-1969', 14], ['van-basten-1964', 15], ['thierry-henry-1977', 16], ['di-stefano-1926', 17], ['sandor-kocsis-1929', 18], ['suarez-1987', 19], ['van-nistelrooy-1976', 20], ['ibrahimovic-1981', 21], ['villa-1981', 22], ['fontaine-1933', 23], ['erling-haaland-2000', 24], ['tichy-1935', 25], ['ronaldo-1976', 10]] },
  { skill: 'fitness', any: ['naturalFitness'], raise: ['naturalFitness'],
    ids: [['kazuyoshi-miura-1967', 1], ['essam-el-hadary-1973', 3], ['roger-milla-1952', 4], ['cristiano-ronaldo-1985', 5], ['modric-1985', 6], ['pepe-1983', 7], ['zanetti-1973', 8], ['giggs-1973', 9], ['ze-roberto-1974', 10], ['dzeko-1986', 12], ['ochoa-1985', 13], ['neuer-1986', 14], ['vozinha-1986', 15], ['buffon-1978', 16], ['peter-shilton-1949', 17], ['zoff-1942', 18], ['stanley-matthews-1915', 19], ['sheringham-1966', 20], ['maldini-1968', 21], ['joaquin-1981', 23], ['lampard-1978', 24], ['ibrahimovic-1981', 25]] },
  { skill: 'flair', any: ['flair'], raise: ['flair'],
    ids: [['garrincha-1933', 1], ['maradona-1960', 2], ['ronaldinho-1980', 3], ['best-1946', 4], ['messi-1987', 5], ['pele-1940', 6], ['cruyff-1947', 7], ['neymar-1992', 8], ['ronaldo-1976', 9], ['zidane-1972', 10], ['okocha-1973', 11], ['stanley-matthews-1915', 13], ['finney-1922', 14], ['baggio-1967', 15], ['iniesta-1984', 17], ['hazard-1991', 18], ['rivellino-1946', 19], ['quaresma-1983', 20], ['cristiano-ronaldo-1985', 21], ['george-weah-1966', 22], ['hagi-1965', 23], ['omar-sivori-1935', 24]] },
  { skill: 'freekicks', any: ['longShots'], raise: ['longShots'],
    ids: [['juninho-pernambucano-1975', 1], ['pele-1940', 2], ['messi-1987', 3], ['ronaldinho-1980', 5], ['beckham-1975', 6], ['cristiano-ronaldo-1985', 7], ['maradona-1960', 8], ['zico-1953', 9], ['koeman-1963', 10], ['ceni-1973', 11], ['carioca-1971', 12], ['del-piero-1974', 13], ['platini-1955', 14], ['pirlo-1979', 15], ['mihajlovic-1969', 16], ['hagi-1965', 17], ['roberto-carlos-1973', 18], ['rivaldo-1972', 19], ['stoichkov-1966', 20], ['zola-1966', 21], ['tostao-1947', 23], ['finney-1922', 24]] },
  { skill: 'gk-aerial', any: ['GK:aerialCommand'], raise: ['GK:aerialCommand'],
    ids: [['yashin-1929', 1], ['schmeichel-1963', 2], ['neuer-1986', 3], ['zoff-1942', 4], ['banks-1937', 5], ['maier-1944', 6], ['van-der-sar-1970', 7], ['cech-1982', 8], ['courtois-1992', 9], ['raya-1995', 10], ['pope-1992', 11], ['kahn-1969', 12], ['casillas-1981', 13], ['buffon-1978', 14], ['chilavert-1965', 15], ['rinat-dasayev-1957', 16], ['jennings-1945', 17], ['peter-shilton-1949', 18], ['grobbelaar-1957', 19], ['lehmann-1969', 20], ['ederson-1993', 21], ['alisson-1992', 22], ['emiliano-martinez-1992', 23], ['vozinha-1986', 24], ['lammens-2002', 25]] },
  { skill: 'gk-feet', any: ['GK:distribution', 'GK:sweeping'], raise: ['GK:distribution', 'GK:sweeping'],
    ids: [['neuer-1986', 1], ['ederson-1993', 2], ['gyula-grosics-1926', 3], ['amadeo-carrizo-1926', 4], ['yashin-1929', 5], ['higuita-1966', 6], ['alisson-1992', 7], ['lloris-1986', 8], ['lawrence-1940', 9], ['bravo-1983', 10], ['chilavert-1965', 12], ['victor-valdes-1982', 13], ['ter-stegen-1992', 14], ['van-der-sar-1970', 17], ['barthez-1971', 18], ['stuy-1945', 20], ['ceni-1973', 21], ['pepe-reina-1982', 22], ['buffon-1978', 23], ['schmeichel-1963', 24], ['jorge-campos-1966', 11]] },
  { skill: 'gk-one-on-one', any: ['GK:oneOnOnes'], raise: ['GK:oneOnOnes'],
    ids: [['neuer-1986', 1], ['alisson-1992', 2], ['buffon-1978', 3], ['ray-clemence-1948', 4], ['casillas-1981', 5], ['courtois-1992', 6], ['banks-1937', 7], ['schmeichel-1963', 8], ['van-der-sar-1970', 9], ['cech-1982', 10], ['kahn-1969', 11], ['emiliano-martinez-1992', 12], ['zoff-1942', 13], ['yashin-1929', 14], ['chilavert-1965', 15], ['maier-1944', 16], ['rinat-dasayev-1957', 17], ['zenga-1960', 18], ['seaman-1963', 19], ['barthez-1971', 20], ['lloris-1986', 21], ['oblak-1993', 22], ['ederson-1993', 23], ['friedel-1971', 24], ['amadeo-carrizo-1926', 25]] },
  { skill: 'gk-penalties', any: ['GK:penaltySaving'], raise: ['GK:penaltySaving'],
    ids: [['yashin-1929', 1], ['handanovic-1985', 2], ['buffon-1978', 4], ['kargus-1952', 5], ['landreau-1979', 8], ['cech-1982', 9], ['costil-1987', 11], ['casillas-1981', 12], ['kopke-1962', 13], ['david-james-1970', 14], ['sorensen-1976', 15], ['schwarzer-1972', 16], ['friedel-1971', 17], ['given-1976', 18], ['robert-green-1980', 20], ['mignolet-1988', 22], ['van-der-sar-1970', 23], ['emiliano-martinez-1992', 24], ['goycochea-1963', 25]] },
  { skill: 'gk-reflexes', any: ['GK:reflexes', 'GK:shotStopping'], raise: ['GK:reflexes', 'GK:shotStopping'],
    ids: [['yashin-1929', 1], ['banks-1937', 2], ['buffon-1978', 3], ['casillas-1981', 4], ['neuer-1986', 5], ['zoff-1942', 6], ['schmeichel-1963', 7], ['kahn-1969', 8], ['maier-1944', 9], ['cech-1982', 10], ['van-der-sar-1970', 11], ['ricardo-zamora-1901', 12], ['planicka-1904', 13], ['gianpiero-combi-1902', 14], ['amadeo-carrizo-1926', 15], ['gregg-1932', 17], ['chilavert-1965', 18], ['rinat-dasayev-1957', 19], ['zenga-1960', 20], ['taffarel-1966', 21], ['seaman-1963', 22], ['courtois-1992', 24], ['emiliano-martinez-1992', 25]] },
  { skill: 'hardest-shot', any: ['longShots'], raise: ['longShots'],
    ids: [['hirst-1967', 2], ['robben-1984', 3], ['steven-reid-1981', 4], ['koeman-1963', 5], ['lampard-1978', 6], ['sangare-1997', 7], ['beckham-1975', 8], ['david-trezeguet-1977', 9], ['yeboah-1966', 11], ['ibrahimovic-1981', 12], ['adriano-1982', 13], ['le-tissier-1968', 14], ['shearer-1970', 15], ['roberto-carlos-1973', 16], ['kerimoglu-1970', 17], ['martins-1984', 18], ['hulk-1986', 20], ['cristiano-ronaldo-1985', 21], ['hutton-1984', 22], ['makaay-1975', 23], ['hitzlsperger-1982', 24], ['hagi-1965', 25]] },
  { skill: 'heading', any: ['heading'], raise: ['heading'],
    ids: [['cristiano-ronaldo-1985', 1], ['muller-1945', 4], ['jardel-1973', 5], ['santillana-1952', 6], ['dixie-dean-1907', 7], ['borgetti-1973', 8], ['telmo-zarra-1921', 9], ['lewandowski-1988', 10], ['sukur-1971', 11], ['pele-1940', 12], ['crouch-1981', 13], ['shearer-1970', 14], ['klose-1978', 15], ['ramos-1986', 16], ['tim-cahill-1979', 17], ['oliver-bierhoff-1968', 18], ['zidane-1972', 19], ['ferguson-1971', 20], ['drogba-1978', 21], ['van-basten-1964', 22], ['alan-hansen-1955', 23], ['cannavaro-1973', 24], ['van-dijk-1991', 25]] },
  { skill: 'interceptions', any: ['anticipation', 'gameReading'], raise: ['anticipation'],
    ids: [['busquets-1988', 1], ['makelele-1973', 2], ['moore-1941', 3], ['beckenbauer-1945', 4], ['alonso-1981', 5], ['baresi-1960', 6], ['maldini-1968', 7], ['rijkaard-1962', 9], ['matthaus-1961', 10], ['keane-1971', 11], ['kante-1991', 12], ['dunga-1963', 13], ['redondo-1969', 14], ['daniele-de-rossi-1983', 15], ['mascherano-1984', 16], ['pique-1987', 17], ['nesta-1976', 18], ['scirea-1953', 19], ['berti-vogts-1946', 20], ['billy-wright-1924', 21], ['jose-leandro-andrade-1901', 22], ['obdulio-varela-1917', 23], ['charlton-1937', 24], ['casemiro-1992', 25]] },
  { skill: 'jumping', any: ['elevation'], raise: ['elevation'],
    ids: [['cristiano-ronaldo-1985', 1], ['en-nesyri-1997', 2], ['fikayo-tomori-1997', 3], ['osimhen-1998', 4], ['ibrahimovic-1981', 5], ['drogba-1978', 6], ['ferguson-1971', 7], ['crouch-1981', 8], ['shearer-1970', 9], ['klose-1978', 10], ['ramos-1986', 11], ['bale-1989', 12], ['kluivert-1976', 13], ['van-basten-1964', 14], ['pele-1940', 15], ['jairzinho-1944', 16], ['hugo-sanchez-1958', 17], ['mario-mandzukic-1986', 19], ['cavani-1987', 20], ['radamel-falcao-1986', 21], ['van-nistelrooy-1976', 22], ['llorente-1985', 23], ['erling-haaland-2000', 24], ['mbappe-1998', 25]] },
  { skill: 'leadership', any: ['leadership'], raise: ['leadership'],
    ids: [['beckenbauer-1945', 1], ['maldini-1968', 2], ['moore-1941', 3], ['keane-1971', 4], ['puyol-1978', 5], ['maradona-1960', 6], ['baresi-1960', 7], ['gerrard-1980', 8], ['cruyff-1947', 9], ['obdulio-varela-1917', 10], ['cafu-1970', 11], ['deschamps-1968', 12], ['adams-1966', 13], ['terry-1980', 14], ['totti-1976', 15], ['bryan-robson-1957', 16], ['ramos-1986', 17], ['kahn-1969', 18], ['raul-1977', 19], ['buffon-1978', 21]] },
  { skill: 'longpassing', any: ['longPassing'], raise: ['longPassing'],
    ids: [['pirlo-1979', 1], ['alonso-1981', 2], ['scholes-1974', 3], ['beckham-1975', 4], ['gerrard-1980', 5], ['toni-kroos-1990', 6], ['xavi-1980', 7], ['modric-1985', 8], ['de-bruyne-1991', 9], ['pogba-1993', 10], ['carrick-1981', 11], ['busquets-1988', 12], ['rodri-1996', 13], ['joshua-kimmich-1995', 14], ['redondo-1969', 16], ['didi-1928', 17], ['gunter-netzer-1944', 18], ['cruyff-1947', 19], ['beckenbauer-1945', 20], ['socrates-1954', 21], ['matthaus-1961', 22], ['keane-1971', 23], ['fabregas-1987', 24], ['david-silva-1986', 25]] },
  { skill: 'longshots', any: ['longShots'], raise: ['longShots'],
    ids: [['juninho-pernambucano-1975', 1], ['roberto-carlos-1973', 2], ['beckham-1975', 3], ['messi-1987', 4], ['cristiano-ronaldo-1985', 5], ['zico-1953', 6], ['pele-1940', 7], ['maradona-1960', 8], ['ronaldinho-1980', 9], ['rivaldo-1972', 10], ['puskas-1927', 11], ['stoichkov-1966', 12], ['rivellino-1946', 13], ['hagi-1965', 14], ['scholes-1974', 15], ['wayne-rooney-1985', 16], ['alonso-1981', 17], ['gerrard-1980', 18], ['lampard-1978', 19], ['pirlo-1979', 20], ['mihajlovic-1969', 21], ['ibrahimovic-1981', 22], ['stankovic-1978', 23], ['baggio-1967', 24], ['hulk-1986', 25]] },
  { skill: 'marking', any: ['marking'], raise: ['marking'],
    ids: [['claudio-gentile-1953', 1], ['jurgen-kohler-1965', 2], ['berti-vogts-1946', 3], ['buchwald-1961', 4], ['stiles-1942', 5], ['tarcisio-burgnich-1939', 6], ['beckenbauer-1945', 7], ['costacurta-1966', 8], ['bergomi-1963', 9], ['scirea-1953', 10], ['picchi-1935', 11], ['facchetti-1942', 12], ['koeman-1963', 14], ['passarella-1953', 15], ['jose-santamaria-1929', 16], ['billy-wright-1924', 17], ['duncan-edwards-1936', 18], ['moore-1941', 19], ['adams-1966', 21], ['stam-1972', 22], ['puyol-1978', 23], ['vidic-1981', 24], ['van-dijk-1991', 25]] },
  { skill: 'offball', any: ['offTheBall'], raise: ['offTheBall'],
    ids: [['thomas-muller-1989', 1], ['inzaghi-1973', 2], ['muller-1945', 3], ['cristiano-ronaldo-1985', 4], ['messi-1987', 5], ['klose-1978', 6], ['erling-haaland-2000', 7], ['benzema-1987', 8], ['cavani-1987', 9], ['aguero-1988', 10], ['suarez-1987', 11], ['ronaldo-1976', 12], ['thierry-henry-1977', 13], ['van-nistelrooy-1976', 14], ['raul-1977', 15], ['eusebio-1942', 16], ['puskas-1927', 17], ['josef-bican-1913', 18], ['jimmy-greaves-1940', 19], ['dixie-dean-1907', 20], ['john-charles-1931', 21], ['bergkamp-1969', 22], ['villa-1981', 23], ['torres-1984', 24], ['mohamed-salah-1992', 25]] },
  { skill: 'pace', any: ['pace'], raise: ['pace'],
    ids: [['thierry-henry-1977', 1], ['mbappe-1998', 2], ['van-de-ven-2001', 3], ['kyle-walker-1990', 4], ['robben-1984', 5], ['bale-1989', 6], ['davies-2000', 7], ['ronaldo-1976', 8], ['traore-1996', 9], ['mohamed-salah-1992', 10], ['antonio-valencia-1985', 12], ['cristiano-ronaldo-1985', 13], ['sane-1996', 14], ['pedro-neto-2000', 15], ['dominik-szoboszlai-2000', 17], ['rudiger-1993', 19], ['karim-adeyemi-2002', 20], ['lennon-1987', 22], ['best-1946', 23], ['pele-1940', 24], ['stanley-matthews-1915', 25]] },
  { skill: 'penalties', any: ['finishing'], raise: ['finishing'],
    ids: [['le-tissier-1968', 1], ['cristiano-ronaldo-1985', 2], ['blanco-1973', 3], ['koeman-1963', 5], ['kane-1993', 6], ['toney-1996', 7], ['van-basten-1964', 8], ['messi-1987', 10], ['maradona-1960', 11], ['totti-1976', 12], ['ibrahimovic-1981', 13], ['zidane-1972', 14], ['pirlo-1979', 15], ['panenka-1948', 16], ['zico-1953', 17], ['baggio-1967', 18], ['shearer-1970', 19], ['lampard-1978', 20], ['gerrard-1980', 21], ['van-nistelrooy-1976', 22], ['ramos-1986', 23], ['neymar-1992', 24], ['ronaldo-1976', 9]] },
  { skill: 'positioning', any: ['positioning'], raise: ['positioning'],
    ids: [['baresi-1960', 1], ['moore-1941', 2], ['maldini-1968', 3], ['scirea-1953', 4], ['beckenbauer-1945', 5], ['nesta-1976', 6], ['zoff-1942', 7], ['yashin-1929', 8], ['neuer-1986', 9], ['buffon-1978', 10], ['ruud-krol-1949', 11], ['carlos-alberto-1944', 12], ['philipp-lahm-1983', 13], ['cafu-1970', 14], ['cannavaro-1973', 15], ['banks-1937', 16], ['maier-1944', 17], ['casillas-1981', 18], ['cech-1982', 19], ['van-dijk-1991', 20], ['terry-1980', 21], ['billy-wright-1924', 22], ['ramos-1986', 23], ['kahn-1969', 24], ['schmeichel-1963', 25]] },
  { skill: 'shortpassing', any: ['shortPassing'], raise: ['shortPassing'],
    ids: [['xavi-1980', 1], ['iniesta-1984', 2], ['messi-1987', 3], ['modric-1985', 4], ['busquets-1988', 5], ['toni-kroos-1990', 6], ['zidane-1972', 7], ['pirlo-1979', 8], ['alonso-1981', 9], ['scholes-1974', 10], ['david-silva-1986', 11], ['fabregas-1987', 12], ['juan-roman-riquelme-1978', 13], ['ronaldinho-1980', 14], ['pele-1940', 15], ['didi-1928', 16], ['kubala-1927', 17], ['di-stefano-1926', 18], ['puskas-1927', 19], ['giuseppe-meazza-1910', 20], ['matthias-sindelar-1903', 21], ['jose-leandro-andrade-1901', 22], ['cruyff-1947', 23], ['platini-1955', 24], ['de-bruyne-1991', 25]] },
  { skill: 'sliding', any: ['sliding'], raise: ['sliding'],
    ids: [['nesta-1976', 1], ['philipp-lahm-1983', 2], ['baresi-1960', 3], ['maldini-1968', 4], ['moore-1941', 5], ['vidic-1981', 6], ['puyol-1978', 7], ['cannavaro-1973', 8], ['gattuso-1978', 9], ['kante-1991', 10], ['ramos-1986', 11], ['terry-1980', 12], ['vieira-1976', 13], ['gerrard-1980', 14], ['parker-1980', 15], ['mascherano-1984', 16], ['carles-rexach-1947', 17], ['berti-vogts-1946', 18], ['claudio-gentile-1953', 19], ['scirea-1953', 20], ['koeman-1963', 21], ['thuram-1972', 22], ['ashley-cole-1980', 23], ['dani-alves-1983', 24], ['van-dijk-1991', 25]] },
  { skill: 'stamina', any: ['stamina'], raise: ['stamina'],
    ids: [['marcelo-brozovic-1992', 1], ['kante-1991', 2], ['park-ji-sung-1981', 3], ['gerrard-1980', 4], ['lampard-1978', 5], ['vidal-1987', 6], ['seedorf-1976', 7], ['rijkaard-1962', 8], ['keane-1971', 9], ['vieira-1976', 10], ['matthaus-1961', 11], ['bastian-schweinsteiger-1984', 12], ['mascherano-1984', 13], ['gattuso-1978', 14], ['duncan-edwards-1936', 15], ['charlton-1937', 16], ['alan-ball-1945', 17], ['neeskens-1951', 18], ['souness-1953', 19], ['bryan-robson-1957', 20], ['essien-1982', 21], ['toure-1983', 22], ['federico-valverde-1998', 23], ['jude-bellingham-2003', 24], ['milner-1986', 25]] },
  { skill: 'strength', any: ['strength'], raise: ['strength'],
    ids: [['hulk-1986', 2], ['john-charles-1931', 3], ['ferguson-1971', 4], ['sol-campbell-1974', 5], ['butcher-1958', 6], ['romelu-lukaku-1993', 8], ['drogba-1978', 9], ['ibrahimovic-1981', 10], ['richards-1988', 11], ['cristiano-ronaldo-1985', 12], ['vieira-1976', 14], ['toure-1983', 15], ['best-1946', 16], ['gattuso-1978', 17], ['stam-1972', 18], ['adriano-1982', 19], ['vieri-1973', 20], ['shearer-1970', 21], ['duncan-edwards-1936', 22], ['stanley-matthews-1915', 23], ['erling-haaland-2000', 25]] },
  { skill: 'tackling', any: ['tackling'], raise: ['tackling'],
    ids: [['maldini-1968', 1], ['baresi-1960', 2], ['moore-1941', 3], ['nesta-1976', 4], ['ramos-1986', 5], ['puyol-1978', 6], ['walter-samuel-1978', 7], ['beckenbauer-1945', 8], ['thuram-1972', 9], ['zanetti-1973', 10], ['rio-ferdinand-1978', 11], ['lucio-1978', 12], ['philipp-lahm-1983', 13], ['scirea-1953', 14], ['cabrini-1957', 15], ['keane-1971', 16], ['gattuso-1978', 17], ['makelele-1973', 18], ['stiles-1942', 19], ['billy-bremner-1942', 20], ['souness-1953', 21], ['duncan-edwards-1936', 22], ['koeman-1963', 23], ['vidic-1981', 24], ['van-dijk-1991', 25]] },
  { skill: 'versatile', any: ['versatility'], raise: ['versatility'],
    ids: [['gullit-1962', 1], ['madeley-1944', 2], ['zanetti-1973', 3], ['milner-1986', 4], ['philipp-lahm-1983', 5], ['john-charles-1931', 6], ['matthaus-1961', 8], ['breitner-1951', 9], ['cruyff-1947', 10], ['nicol-1961', 11], ['wayne-rooney-1985', 12], ['young-1985', 13], ['mascherano-1984', 14], ['stones-1994', 15], ['joshua-kimmich-1995', 16], ['david-alaba-1992', 17], ['thomas-muller-1989', 18], ['koeman-1963', 19], ['rijkaard-1962', 20], ['luis-enrique-1970', 21], ['cazorla-1984', 22], ['azpilicueta-1989', 23], ['guerreiro-1993', 24], ['can-1994', 25]] },
  { skill: 'vision', any: ['vision'], raise: ['vision'],
    ids: [['maradona-1960', 1], ['cruyff-1947', 2], ['messi-1987', 3], ['pele-1940', 4], ['zidane-1972', 5], ['xavi-1980', 6], ['iniesta-1984', 7], ['platini-1955', 8], ['zico-1953', 9], ['didi-1928', 10], ['puskas-1927', 11], ['michael-laudrup-1964', 12], ['pirlo-1979', 13], ['modric-1985', 14], ['scholes-1974', 15], ['mesut-ozil-1988', 16], ['de-bruyne-1991', 17], ['totti-1976', 18], ['baggio-1967', 19], ['hagi-1965', 20], ['juan-roman-riquelme-1978', 21], ['socrates-1954', 22], ['charlton-1937', 23], ['zizinho-1921', 24], ['toni-kroos-1990', 25]] },
  { skill: 'workrate', any: ['workRate'], raise: ['workRate'],
    ids: [['kante-1991', 1], ['park-ji-sung-1981', 2], ['kuyt-1980', 3], ['klinsmann-1964', 4], ['gattuso-1978', 5], ['gerrard-1980', 6], ['henderson-1990', 7], ['milner-1986', 8], ['thomas-muller-1989', 9], ['mane-1992', 10], ['roberto-firmino-1991', 11], ['carlos-tevez-1984', 12], ['wayne-rooney-1985', 13], ['davids-1973', 14], ['makelele-1973', 15], ['matthaus-1961', 16], ['neeskens-1951', 17], ['berti-vogts-1946', 18], ['charlton-1937', 19], ['billy-bremner-1942', 20], ['hidegkuti-1922', 21], ['stanley-matthews-1915', 22], ['duncan-edwards-1936', 23]] },
]

const { flags } = args()
const almanac = readAlmanac()
const docs = new Map<string, any>()
const bare = (attr: string) => attr.replace(/^GK:/, '')
const valueOf = (p: any, attr: string): number | undefined => {
  attr = bare(attr)
  const group = ['technical', 'physical', 'mental', 'tactical', 'goalkeeping', 'intangibles'].find((g) => attr in p.player.attributes[g])
  return group ? p.player.attributes[group][attr] : undefined
}
for (const { skill, any, raise, ids } of LISTS) {
  for (const [id, rank] of ids) {
    const doc = docs.get(id) ?? structuredClone(almanac.people.get(id))
    if (!doc?.player) { console.error(`missing: ${id}`); continue }
    if (rank >= DEEP_RANK && doc.player.stature <= DEEP_STATURE) { console.log(`skip ${id} #${rank} ${skill}: deep in the list, 4.0 stars overall`); continue }
    if (any.some((a) => (valueOf(doc, a) ?? 0) >= FLOOR)) continue
    for (const attr of raise.map(bare)) {
      const group = ['technical', 'physical', 'mental', 'tactical', 'goalkeeping', 'intangibles'].find((g) => attr in doc.player.attributes[g])!
      const key = `${id}:${attr}`
      if (SKIP[key]) { console.log(`skip ${key}: ${SKIP[key]}`); continue }
      const target = SET[key]?.[0] ?? FLOOR
      const was = doc.player.attributes[group][attr]
      if (was >= target) continue
      console.log(`${id} ${attr} ${was} -> ${target} (#${rank} ${skill})${SET[key] ? ' ' + SET[key][1] : ''}`)
      doc.player.attributes[group][attr] = target
      docs.set(id, doc)
    }
  }
}
const changes: Change[] = [...docs].map(([id, doc]) => ({ kind: 'person', id, doc }))
console.log(`${changes.length} people to change`)
if (flags.has('apply')) process.exit((await commit(changes)) ? 0 : 1)
