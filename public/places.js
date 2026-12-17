// Places on Earth: the chat rooms, the flags, and where posts get placed by the city they name.
// Shared by the page (served as /places.js) and the server (bundled into the Worker).
// Each entry: id|name|lat|lng|country code. Edit freely; ids are room links, so keep old ones.
const RAW = 'santa-fe|Santa Fe|35.69|-105.94|US;albuquerque|Albuquerque|35.08|-106.65|US;las-cruces|Las Cruces|32.32|-106.76|US;taos|Taos|36.41|-105.57|US;roswell|Roswell|33.39|-104.52|US;farmington|Farmington|36.73|-108.22|US;gallup|Gallup|35.53|-108.74|US;los-alamos|Los Alamos|35.88|-106.3|US;flagstaff|Flagstaff|35.2|-111.65|US;durango|Durango|37.28|-107.88|US;amarillo|Amarillo|35.22|-101.83|US;el-paso|El Paso|31.76|-106.49|US;denver|Denver|39.74|-104.99|US;boulder|Boulder|40.01|-105.27|US;colorado-springs|Colorado Springs|38.83|-104.82|US;salt-lake-city|Salt Lake City|40.76|-111.89|US;phoenix|Phoenix|33.45|-112.07|US;tucson|Tucson|32.22|-110.97|US;las-vegas|Las Vegas|36.17|-115.14|US;los-angeles|Los Angeles|34.05|-118.24|US;san-diego|San Diego|32.72|-117.16|US;san-francisco|San Francisco|37.77|-122.42|US;san-jose|San Jose|37.34|-121.89|US;sacramento|Sacramento|38.58|-121.49|US;portland|Portland|45.52|-122.68|US;seattle|Seattle|47.61|-122.33|US;boise|Boise|43.62|-116.2|US;anchorage|Anchorage|61.22|-149.9|US;honolulu|Honolulu|21.31|-157.86|US;dallas|Dallas|32.78|-96.8|US;houston|Houston|29.76|-95.37|US;austin|Austin|30.27|-97.74|US;san-antonio|San Antonio|29.42|-98.49|US;oklahoma-city|Oklahoma City|35.47|-97.52|US;kansas-city|Kansas City|39.1|-94.58|US;omaha|Omaha|41.26|-95.93|US;minneapolis|Minneapolis|44.98|-93.27|US;chicago|Chicago|41.88|-87.63|US;milwaukee|Milwaukee|43.04|-87.91|US;st-louis|St. Louis|38.63|-90.2|US;detroit|Detroit|42.33|-83.05|US;indianapolis|Indianapolis|39.77|-86.16|US;columbus|Columbus|39.96|-83|US;cleveland|Cleveland|41.5|-81.69|US;cincinnati|Cincinnati|39.1|-84.51|US;louisville|Louisville|38.25|-85.76|US;nashville|Nashville|36.16|-86.78|US;memphis|Memphis|35.15|-90.05|US;new-orleans|New Orleans|29.95|-90.07|US;atlanta|Atlanta|33.75|-84.39|US;miami|Miami|25.76|-80.19|US;orlando|Orlando|28.54|-81.38|US;tampa|Tampa|27.95|-82.46|US;charlotte|Charlotte|35.23|-80.84|US;raleigh|Raleigh|35.78|-78.64|US;washington-dc|Washington DC|38.91|-77.04|US;baltimore|Baltimore|39.29|-76.61|US;philadelphia|Philadelphia|39.95|-75.17|US;pittsburgh|Pittsburgh|40.44|-79.99|US;new-york|New York|40.71|-74.01|US;boston|Boston|42.36|-71.06|US;buffalo|Buffalo|42.89|-78.88|US;toronto|Toronto|43.65|-79.38|CA;montreal|Montreal|45.5|-73.57|CA;vancouver|Vancouver|49.28|-123.12|CA;calgary|Calgary|51.05|-114.07|CA;mexico-city|Mexico City|19.43|-99.13|MX;guadalajara|Guadalajara|20.66|-103.35|MX;monterrey|Monterrey|25.69|-100.32|MX;tijuana|Tijuana|32.51|-117.04|MX;havana|Havana|23.11|-82.37|CU;san-juan|San Juan|18.47|-66.11|PR;bogota|Bogota|4.71|-74.07|CO;lima|Lima|-12.05|-77.04|PE;santiago|Santiago|-33.45|-70.67|CL;buenos-aires|Buenos Aires|-34.6|-58.38|AR;sao-paulo|Sao Paulo|-23.55|-46.63|BR;rio-de-janeiro|Rio de Janeiro|-22.91|-43.17|BR;london|London|51.51|-0.13|GB;manchester|Manchester|53.48|-2.24|GB;dublin|Dublin|53.35|-6.26|IE;paris|Paris|48.86|2.35|FR;madrid|Madrid|40.42|-3.7|ES;barcelona|Barcelona|41.39|2.17|ES;lisbon|Lisbon|38.72|-9.14|PT;rome|Rome|41.9|12.5|IT;milan|Milan|45.46|9.19|IT;berlin|Berlin|52.52|13.4|DE;munich|Munich|48.14|11.58|DE;amsterdam|Amsterdam|52.37|4.9|NL;brussels|Brussels|50.85|4.35|BE;zurich|Zurich|47.38|8.54|CH;vienna|Vienna|48.21|16.37|AT;prague|Prague|50.08|14.44|CZ;warsaw|Warsaw|52.23|21.01|PL;stockholm|Stockholm|59.33|18.07|SE;copenhagen|Copenhagen|55.68|12.57|DK;oslo|Oslo|59.91|10.75|NO;helsinki|Helsinki|60.17|24.94|FI;athens|Athens|37.98|23.73|GR;istanbul|Istanbul|41.01|28.98|TR;kyiv|Kyiv|50.45|30.52|UA;cairo|Cairo|30.04|31.24|EG;casablanca|Casablanca|33.57|-7.59|MA;lagos|Lagos|6.52|3.38|NG;nairobi|Nairobi|-1.29|36.82|KE;johannesburg|Johannesburg|-26.2|28.05|ZA;cape-town|Cape Town|-33.92|18.42|ZA;dubai|Dubai|25.2|55.27|AE;tel-aviv|Tel Aviv|32.09|34.78|IL;riyadh|Riyadh|24.71|46.68|SA;karachi|Karachi|24.86|67|PK;mumbai|Mumbai|19.08|72.88|IN;delhi|Delhi|28.61|77.21|IN;bangalore|Bangalore|12.97|77.59|IN;dhaka|Dhaka|23.81|90.41|BD;bangkok|Bangkok|13.76|100.5|TH;singapore|Singapore|1.35|103.82|SG;kuala-lumpur|Kuala Lumpur|3.14|101.69|MY;jakarta|Jakarta|-6.21|106.85|ID;manila|Manila|14.6|120.98|PH;ho-chi-minh-city|Ho Chi Minh City|10.82|106.63|VN;hong-kong|Hong Kong|22.32|114.17|HK;taipei|Taipei|25.03|121.57|TW;shanghai|Shanghai|31.23|121.47|CN;beijing|Beijing|39.9|116.41|CN;seoul|Seoul|37.57|126.98|KR;tokyo|Tokyo|35.68|139.69|JP;osaka|Osaka|34.69|135.5|JP;sydney|Sydney|-33.87|151.21|AU;melbourne|Melbourne|-37.81|144.96|AU;brisbane|Brisbane|-27.47|153.03|AU;perth|Perth|-31.95|115.86|AU;auckland|Auckland|-36.85|174.76|NZ;fresno|Fresno|36.74|-119.79|US;long-beach|Long Beach|33.77|-118.19|US;oakland|Oakland|37.8|-122.27|US;anaheim|Anaheim|33.84|-117.91|US;santa-barbara|Santa Barbara|34.42|-119.7|US;palm-springs|Palm Springs|33.83|-116.55|US;reno|Reno|39.53|-119.81|US;spokane|Spokane|47.66|-117.43|US;tacoma|Tacoma|47.25|-122.44|US;fort-worth|Fort Worth|32.76|-97.33|US;corpus-christi|Corpus Christi|27.8|-97.4|US;lubbock|Lubbock|33.58|-101.86|US;tulsa|Tulsa|36.15|-95.99|US;wichita|Wichita|37.69|-97.34|US;little-rock|Little Rock|34.75|-92.29|US;jacksonville|Jacksonville|30.33|-81.66|US;savannah|Savannah|32.08|-81.09|US;charleston|Charleston|32.78|-79.93|US;richmond|Richmond|37.54|-77.44|US;virginia-beach|Virginia Beach|36.85|-75.98|US;knoxville|Knoxville|35.96|-83.92|US;chattanooga|Chattanooga|35.05|-85.31|US;asheville|Asheville|35.6|-82.55|US;lexington|Lexington|38.04|-84.5|US;des-moines|Des Moines|41.59|-93.62|US;madison|Madison|43.07|-89.4|US;grand-rapids|Grand Rapids|42.96|-85.67|US;ann-arbor|Ann Arbor|42.28|-83.74|US;toledo|Toledo|41.65|-83.54|US;rochester|Rochester|43.16|-77.61|US;albany|Albany|42.65|-73.76|US;syracuse|Syracuse|43.05|-76.15|US;hartford|Hartford|41.76|-72.67|US;providence|Providence|41.82|-71.41|US;newark|Newark|40.74|-74.17|US;fort-lauderdale|Fort Lauderdale|26.12|-80.14|US;key-west|Key West|24.56|-81.78|US;tallahassee|Tallahassee|30.44|-84.28|US;baton-rouge|Baton Rouge|30.45|-91.19|US;sioux-falls|Sioux Falls|43.55|-96.73|US;fargo|Fargo|46.88|-96.79|US;billings|Billings|45.78|-108.5|US;missoula|Missoula|46.87|-113.99|US;bozeman|Bozeman|45.68|-111.04|US;jackson-hole|Jackson Hole|43.48|-110.76|US;cheyenne|Cheyenne|41.14|-104.82|US;fort-collins|Fort Collins|40.59|-105.08|US;aspen|Aspen|39.19|-106.82|US;sedona|Sedona|34.87|-111.76|US;scottsdale|Scottsdale|33.49|-111.93|US;tempe|Tempe|33.43|-111.94|US;juneau|Juneau|58.3|-134.42|US;ottawa|Ottawa|45.42|-75.7|CA;quebec-city|Quebec City|46.81|-71.21|CA;edmonton|Edmonton|53.55|-113.49|CA;winnipeg|Winnipeg|49.9|-97.14|CA;halifax|Halifax|44.65|-63.58|CA;cancun|Cancun|21.16|-86.85|MX;puerto-vallarta|Puerto Vallarta|20.65|-105.23|MX;oaxaca|Oaxaca|17.07|-96.73|MX;merida|Merida|20.97|-89.62|MX;playa-del-carmen|Playa del Carmen|20.63|-87.08|MX;cabo-san-lucas|Cabo San Lucas|22.89|-109.91|MX;puebla|Puebla|19.04|-98.21|MX;panama-city|Panama City|8.98|-79.52|PA;guatemala-city|Guatemala City|14.63|-90.51|GT;santo-domingo|Santo Domingo|18.49|-69.93|DO;kingston|Kingston|17.97|-76.79|JM;medellin|Medellin|6.24|-75.58|CO;cartagena|Cartagena|10.39|-75.48|CO;cali|Cali|3.45|-76.53|CO;quito|Quito|-0.18|-78.47|EC;caracas|Caracas|10.48|-66.9|VE;la-paz|La Paz|-16.5|-68.15|BO;montevideo|Montevideo|-34.9|-56.16|UY;brasilia|Brasilia|-15.79|-47.88|BR;salvador|Salvador|-12.97|-38.5|BR;recife|Recife|-8.05|-34.9|BR;fortaleza|Fortaleza|-3.73|-38.53|BR;belo-horizonte|Belo Horizonte|-19.92|-43.94|BR;porto-alegre|Porto Alegre|-30.03|-51.23|BR;curitiba|Curitiba|-25.43|-49.27|BR;cusco|Cusco|-13.53|-71.97|PE;edinburgh|Edinburgh|55.95|-3.19|GB;glasgow|Glasgow|55.86|-4.25|GB;liverpool|Liverpool|53.41|-2.98|GB;leeds|Leeds|53.8|-1.55|GB;bristol|Bristol|51.45|-2.59|GB;brighton|Brighton|50.82|-0.14|GB;cardiff|Cardiff|51.48|-3.18|GB;belfast|Belfast|54.6|-5.93|GB;birmingham|Birmingham|52.49|-1.89|GB;newcastle|Newcastle|54.98|-1.61|GB;cork|Cork|51.9|-8.47|IE;porto|Porto|41.16|-8.63|PT;seville|Seville|37.39|-5.98|ES;valencia|Valencia|39.47|-0.38|ES;malaga|Malaga|36.72|-4.42|ES;bilbao|Bilbao|43.26|-2.93|ES;ibiza|Ibiza|38.91|1.43|ES;palma|Palma|39.57|2.65|ES;marseille|Marseille|43.3|5.37|FR;lyon|Lyon|45.76|4.84|FR;toulouse|Toulouse|43.6|1.44|FR;bordeaux|Bordeaux|44.84|-0.58|FR;monaco|Monaco|43.74|7.42|MC;naples|Naples|40.85|14.27|IT;florence|Florence|43.77|11.26|IT;venice|Venice|45.44|12.32|IT;turin|Turin|45.07|7.69|IT;bologna|Bologna|44.49|11.34|IT;hamburg|Hamburg|53.55|9.99|DE;cologne|Cologne|50.94|6.96|DE;frankfurt|Frankfurt|50.11|8.68|DE;stuttgart|Stuttgart|48.78|9.18|DE;dusseldorf|Dusseldorf|51.23|6.77|DE;leipzig|Leipzig|51.34|12.37|DE;dresden|Dresden|51.05|13.74|DE;rotterdam|Rotterdam|51.92|4.48|NL;the-hague|The Hague|52.07|4.3|NL;antwerp|Antwerp|51.22|4.4|BE;geneva|Geneva|46.2|6.14|CH;basel|Basel|47.56|7.59|CH;salzburg|Salzburg|47.81|13.06|AT;budapest|Budapest|47.5|19.04|HU;krakow|Krakow|50.06|19.94|PL;bucharest|Bucharest|44.43|26.1|RO;belgrade|Belgrade|44.79|20.45|RS;zagreb|Zagreb|45.81|15.98|HR;ljubljana|Ljubljana|46.06|14.51|SI;sarajevo|Sarajevo|43.86|18.41|BA;thessaloniki|Thessaloniki|40.64|22.94|GR;reykjavik|Reykjavik|64.15|-21.94|IS;tallinn|Tallinn|59.44|24.75|EE;riga|Riga|56.95|24.11|LV;vilnius|Vilnius|54.69|25.28|LT;moscow|Moscow|55.76|37.62|RU;saint-petersburg|Saint Petersburg|59.93|30.34|RU;lviv|Lviv|49.84|24.03|UA;odesa|Odesa|46.48|30.73|UA;tbilisi|Tbilisi|41.72|44.79|GE;yerevan|Yerevan|40.18|44.51|AM;baku|Baku|40.41|49.87|AZ;valletta|Valletta|35.9|14.51|MT;dubrovnik|Dubrovnik|42.65|18.09|HR;gothenburg|Gothenburg|57.71|11.97|SE;bergen|Bergen|60.39|5.32|NO;abu-dhabi|Abu Dhabi|24.45|54.38|AE;doha|Doha|25.29|51.53|QA;jerusalem|Jerusalem|31.77|35.21|;beirut|Beirut|33.89|35.5|LB;amman|Amman|31.95|35.93|JO;ankara|Ankara|39.93|32.86|TR;tehran|Tehran|35.69|51.39|IR;baghdad|Baghdad|33.32|44.36|IQ;kuwait-city|Kuwait City|29.38|47.99|KW;muscat|Muscat|23.59|58.41|OM;jeddah|Jeddah|21.49|39.19|SA;marrakech|Marrakech|31.63|-7.99|MA;tunis|Tunis|36.81|10.18|TN;algiers|Algiers|36.75|3.06|DZ;accra|Accra|5.6|-0.19|GH;dakar|Dakar|14.72|-17.47|SN;abuja|Abuja|9.08|7.4|NG;addis-ababa|Addis Ababa|9.03|38.74|ET;kampala|Kampala|0.35|32.58|UG;kigali|Kigali|-1.95|30.06|RW;dar-es-salaam|Dar es Salaam|-6.79|39.21|TZ;zanzibar|Zanzibar|-6.16|39.2|TZ;kinshasa|Kinshasa|-4.44|15.27|CD;luanda|Luanda|-8.84|13.23|AO;durban|Durban|-29.86|31.03|ZA;harare|Harare|-17.83|31.05|ZW;lahore|Lahore|31.55|74.34|PK;islamabad|Islamabad|33.68|73.05|PK;kolkata|Kolkata|22.57|88.36|IN;chennai|Chennai|13.08|80.27|IN;hyderabad|Hyderabad|17.39|78.49|IN;pune|Pune|18.52|73.86|IN;goa|Goa|15.5|73.83|IN;jaipur|Jaipur|26.91|75.79|IN;kathmandu|Kathmandu|27.72|85.32|NP;colombo|Colombo|6.93|79.86|LK;yangon|Yangon|16.87|96.2|MM;hanoi|Hanoi|21.03|105.85|VN;phnom-penh|Phnom Penh|11.56|104.92|KH;chiang-mai|Chiang Mai|18.79|98.99|TH;phuket|Phuket|7.89|98.4|TH;bali|Bali|-8.41|115.19|ID;cebu|Cebu|10.32|123.89|PH;guangzhou|Guangzhou|23.13|113.26|CN;shenzhen|Shenzhen|22.54|114.06|CN;chengdu|Chengdu|30.57|104.07|CN;chongqing|Chongqing|29.56|106.55|CN;wuhan|Wuhan|30.59|114.31|CN;hangzhou|Hangzhou|30.27|120.15|CN;macau|Macau|22.2|113.54|MO;busan|Busan|35.18|129.08|KR;kyoto|Kyoto|35.01|135.77|JP;fukuoka|Fukuoka|33.59|130.4|JP;sapporo|Sapporo|43.06|141.35|JP;nagoya|Nagoya|35.18|136.91|JP;yokohama|Yokohama|35.44|139.64|JP;okinawa|Okinawa|26.21|127.68|JP;ulaanbaatar|Ulaanbaatar|47.89|106.91|MN;almaty|Almaty|43.24|76.89|KZ;tashkent|Tashkent|41.3|69.24|UZ;adelaide|Adelaide|-34.93|138.6|AU;gold-coast|Gold Coast|-28.02|153.4|AU;canberra|Canberra|-35.28|149.13|AU;hobart|Hobart|-42.88|147.33|AU;darwin|Darwin|-12.46|130.84|AU;wellington|Wellington|-41.29|174.78|NZ;christchurch|Christchurch|-43.53|172.64|NZ;queenstown|Queenstown|-45.03|168.66|NZ;san-jose-cr|San Jose|9.93|-84.08|CR;suva|Suva|-18.14|178.44|FJ;antarctica|Antarctica|-77.85|166.67|AQ';

export const PLACES = RAW.split(';').map((s) => {
  const [id, n, lat, lng, cc] = s.split('|');
  return { id, n, lat: +lat, lng: +lng, cc };
});
export const byId = new Map(PLACES.map((p) => [p.id, p]));

// Old DRIP DROP World room links (?room=...) that point at a place under another id.
const LEGACY = { bengaluru: 'bangalore', 'new-york-city': 'new-york', manhattan: 'new-york', brooklyn: 'new-york', 'jersey-city': 'new-york', 'miami-beach': 'miami' };

// The world's major art markets (Jeffrey, Dec 16 2026): always hot zones on the map, always named, and searched more often.
// The big U.S. markets, every Art Basel host (Basel, Miami Beach, Hong Kong, Paris, Doha) and the main art capitals elsewhere.
export const ART_MARKETS = ['new-york', 'los-angeles', 'san-francisco', 'chicago', 'miami', 'santa-fe', 'london', 'paris', 'basel', 'hong-kong', 'doha',
  'berlin', 'tokyo', 'seoul', 'shanghai', 'beijing', 'mexico-city', 'sao-paulo', 'dubai', 'zurich', 'milan', 'venice', 'madrid', 'brussels', 'singapore',
  'sydney', 'toronto', 'vienna', 'amsterdam', 'cologne', 'taipei', 'mumbai', 'houston', 'dallas', 'washington-dc', 'aspen'].filter((id) => byId.has(id));
// Music and performance capitals, on top of the art markets. Together they are the creative hubs: always hot zones on the
// map, always named, and searched more often (Jeffrey, Dec 16 2026: music is art too; all creative events, everywhere).
export const MUSIC_CITIES = ['nashville', 'austin', 'new-orleans', 'memphis', 'atlanta', 'detroit', 'seattle', 'las-vegas', 'montreal', 'dublin', 'manchester',
  'barcelona', 'stockholm', 'lagos', 'cape-town', 'rio-de-janeiro', 'buenos-aires', 'melbourne', 'kingston', 'havana'].filter((id) => byId.has(id));
export const CREATIVE_HUBS = [...new Set([...ART_MARKETS, ...MUSIC_CITIES])];
export const CONTINENTS = { na: 'North America', sa: 'South America', eu: 'Europe', af: 'Africa', as: 'Asia', oc: 'Oceania', an: 'Antarctica' };
const CC_CONT = {};
const put = (k, list) => list.split(' ').forEach((cc) => { CC_CONT[cc] = k; });
put('na', 'US PR CA MX CU PA GT DO JM CR HN SV NI BZ HT BS BB TT GL BM KY VI AG LC GD VC DM KN AW CW');
put('sa', 'CO PE CL AR BR EC VE BO UY PY GY SR GF FK');
put('eu', 'GB IE FR MC ES PT IT DE NL BE CH AT CZ PL SE DK NO FI GR UA HU RO RS HR SI BA IS EE LV LT RU MT LU SK BG MD BY AL MK ME XK AD LI SM VA FO GI IM JE GG');
put('as', 'TR GE AM AZ AE IL PS SA PK IN BD TH SG MY ID PH VN HK TW CN MO KR KP JP QA LB JO IR IQ KW OM NP LK MM KH LA MN KZ UZ KG TJ TM AF BT MV BN TL YE SY BH CY');
put('af', 'EG MA NG KE ZA TN DZ GH SN ET UG RW TZ CD AO ZW LY SD SS SO DJ ER CM CI ML BF NE TD CF CG GA GQ BJ TG LR SL GN GW GM MR MW ZM MZ MG MU SC BW NA LS SZ CV RE');
put('oc', 'AU NZ FJ PG SB VU NC PF WS TO FM MH PW KI NR TV GU');
put('an', 'AQ');

/** Continent key for a country code, else from the point. */
export function continentOf(cc, lat, lng) {
  if (cc && CC_CONT[cc]) return CC_CONT[cc];
  if (lat == null || lng == null) return null;
  if (lat < -60) return 'an';
  if (lng < -25) return lat > 12 ? 'na' : lat > 7 && lng < -77 ? 'na' : 'sa';
  if (lng > 110 && lat < -10) return 'oc';
  if (lng > 140 && lat < 0) return 'oc';
  if (lat > 35 && lng < 40) return 'eu';
  if (lng < 52 && lat < 35) return lat > 30 && lng > 33 ? 'as' : 'af';
  return 'as';
}

export function miles(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 7917.6 * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Nearest listed place within maxMiles (default 300) of a point, else null. */
export function nearest(lat, lng, maxMiles = 300) {
  let best = null, bd = maxMiles;
  for (const p of PLACES) {
    if (Math.abs(p.lat - lat) * 69 > bd) continue; // a degree of latitude is ~69 miles: skip the far ones cheaply
    const d = miles(lat, lng, p.lat, p.lng);
    if (d <= bd) { bd = d; best = p; }
  }
  return best;
}

export const flag = (cc) => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '\u{1F30D}');

/* ------------------------------------------------------------------ rooms */
// w = whole world · k.<continent> · n.<country> · c.<place> · g.<lat>_<lng> (a 1° spot) · e.<id> (one event or drop)
export const ROOM_RX = /^(w|k\.(na|sa|eu|af|as|oc|an)|n\.[a-z]{2}|c\.[a-z0-9-]{1,40}|g\.-?\d{1,2}_-?\d{1,3}|e\.[a-z0-9]{4,24})$/;
export const placeRoom = (p) => 'c.' + p.id;
export const countryRoom = (cc) => 'n.' + String(cc).toLowerCase();
export const continentRoom = (k) => 'k.' + k;
export const cellRoom = (lat, lng) => 'g.' + Math.floor(lat) + '_' + Math.floor(lng);
export function hash36(s) {
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 12);
}
export const eventRoom = (itemId) => 'e.' + hash36(String(itemId));

/** Map an old or loose room link (?room=tokyo, ?room=world) to a room key, else null. */
export function legacyRoom(v) {
  v = String(v || '').toLowerCase().trim();
  if (!v) return null;
  if (ROOM_RX.test(v)) return v;
  if (v === 'world') return 'w';
  const id = LEGACY[v] || v;
  return byId.has(id) ? 'c.' + id : null;
}

/** The rooms you can pick at a point, from the smallest to the whole world. */
export function roomsAt(lat, lng) {
  const p = nearest(lat, lng, 120), out = [];
  out.push({ key: cellRoom(lat, lng), tier: 'Spot', name: p ? 'Around ' + p.n : 'This spot' });
  if (p) out.push({ key: placeRoom(p), tier: 'City', name: p.n, cc: p.cc });
  const near = p || nearest(lat, lng, 600);
  if (near && near.cc) out.push({ key: countryRoom(near.cc), tier: 'Country', cc: near.cc });
  const k = near ? continentOf(near.cc, near.lat, near.lng) : null; // open ocean: no continent room
  if (k) out.push({ key: continentRoom(k), tier: 'Continent', name: CONTINENTS[k] });
  out.push({ key: 'w', tier: 'World', name: 'Whole World' });
  return out;
}

/* ------------------------------------------------------ placing a post */
// Names that are also common words or first names: trusted only after "in", "at", "near"... or as a #hashtag.
const SHAKY = new Set(['Austin', 'Phoenix', 'Madison', 'Florence', 'Kingston', 'Charlotte', 'Salvador', 'Orlando', 'Denver', 'Dallas', 'Houston',
  'Cleveland', 'Lincoln', 'Jackson', 'Victoria', 'Aurora', 'Mesa', 'Paris', 'Sydney', 'Cali', 'Bali', 'Goa', 'Porto', 'Palma', 'Nice', 'Reading',
  'Darwin', 'Durban', 'Cork', 'Lima', 'Valencia', 'Columbus', 'Boulder', 'Richmond', 'Lexington', 'Providence', 'Wellington', 'Savannah',
  'Charleston', 'Raleigh', 'Tempe', 'Fargo', 'Reno', 'Taos', 'Gallup', 'Albany', 'Rochester', 'Toledo', 'Aspen', 'Sedona', 'Billings', 'Durango',
  'Cheyenne', 'Brighton', 'Bristol', 'Santiago', 'Memphis', 'Buffalo', 'Venice', 'Naples', 'Athens', 'Hobart', 'Monaco', 'Ibiza', 'Cartagena',
  'Merida', 'Salem', 'Jacksonville', 'Missoula', 'Bozeman', 'Hamilton', 'Eugene', 'Queens', 'Macau', 'Okinawa', 'Zanzibar']);
const ALIAS = { NYC: 'new-york', 'D.C.': 'washington-dc', DC: 'washington-dc', 'L.A.': 'los-angeles', LA: 'los-angeles', ABQ: 'albuquerque',
  SF: 'san-francisco', CDMX: 'mexico-city', 'New York City': 'new-york', Bengaluru: 'bangalore', 'Sao Paulo': 'sao-paulo', 'St Louis': 'st-louis',
  'Saint Louis': 'st-louis', Philly: 'philadelphia', Brooklyn: 'new-york', Manhattan: 'new-york', 'Jersey City': 'new-york', 'Miami Beach': 'miami', NOLA: 'new-orleans', Vegas: 'las-vegas', Frisco: 'san-francisco', Montréal: 'montreal' };
const STRICT_ALIAS = new Set(['LA', 'DC', 'SF']); // only in capitals, never as words
let RX = null, byName = null, byTag = null;
const flatten = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const plain = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '');
function build() {
  byName = new Map(); byTag = new Map();
  for (const p of PLACES) {
    const k = plain(p.n).toLowerCase();
    if (!byName.has(k)) byName.set(k, p);
    if (!byTag.has(flatten(plain(p.n)))) byTag.set(flatten(plain(p.n)), p);
  }
  for (const [a, id] of Object.entries(ALIAS)) { const p = byId.get(id); if (p) { byName.set(plain(a).toLowerCase(), p); byTag.set(flatten(plain(a)), p); } }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alt = [...byName.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
  RX = new RegExp('(?:^|[^\\p{L}#@/.])(' + alt + ')(?![\\p{L}])', 'giu');
}
const LEAD = /(?:^|\s)(?:in|at|near|around|downtown|across|outside|from|over|on|all over|tonight in|today in|live in|happening in|here in|out in)\s+(?:the\s+|downtown\s+)?$/i;
const TAG = /#([\p{L}0-9_]{2,40})/gu;

/** Find the place a post talks about. Returns a place or null. `hint` = a place id the post is expected to mention. */
export function geoparse(text, hint) {
  if (typeof text !== 'string' || !text) return null;
  if (!RX) build();
  text = plain(text);
  for (const m of text.matchAll(TAG)) { const p = byTag.get(flatten(m[1])); if (p) return p; }
  let best = null;
  RX.lastIndex = 0;
  for (const m of text.matchAll(RX)) {
    const name = m[1], at = m.index + m[0].length - name.length;
    const upper = name === name.toUpperCase();
    if (name[0] !== name[0].toUpperCase()) continue; // "in nice weather"
    const key = name.toLowerCase();
    const p = byName.get(key);
    if (!p) continue;
    const alias = Object.keys(ALIAS).find((a) => a.toLowerCase() === key);
    if (alias && STRICT_ALIAS.has(alias) && !upper) continue;
    const lead = LEAD.test(text.slice(Math.max(0, at - 24), at));
    if (hint && p.id === hint) return p;
    if (SHAKY.has(p.n) && !lead && !alias) continue;
    if (lead) return p;
    best = best || p;
  }
  if (!best && hint) {
    // A city search: accept the city's full name in any case, unless it is a common word.
    const p = byId.get(hint);
    if (p && !SHAKY.has(p.n) && plain(text).toLowerCase().includes(plain(p.n).toLowerCase())) return p;
  }
  return best;
}
