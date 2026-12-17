// Researched events: real art, music and other creative events, looked up on the organizers' own pages.
// Each entry is plain JSON: {"id","kind","title","text","url","venue","city","lat","lng","start","end"}.
//   kind  : exhibition | fair | opening | sculpture | talk | art | livepaint | music | festival | performance | film
//   text  : one line in OUR OWN words (never copied from the page), at most 160 characters
//   url   : the official https page for the event
//   start, end : YYYY-MM-DD, the full run (the same day twice for a one-day event)
// The array below must stay valid JSON. `npm test` checks every entry (test/curated.test.js) and refuses bad ones.
// The server shows an event from three weeks before it starts until it ends (normCurated in src/sources.js).
export const CURATED = [
];
